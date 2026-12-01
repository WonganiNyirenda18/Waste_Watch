
from flask import Flask, jsonify, request, send_from_directory, url_for
from flask_cors import CORS
from datetime import datetime, timezone
import json
import math
import os
import re
import tempfile
import uuid

from database import test_connection

from calculate_weighted_suitability import (
    run_analysis,
    PROFILES,
    OUTPUT_DIR,
    EXCLUSION_MASK,
    RASTERS,
)


# ==========================================
# WASTEWATCH GIS API
# ==========================================

app = Flask(__name__)
CORS(app)

LATEST_ANALYSIS_FILE = os.path.join(OUTPUT_DIR, "latest_analysis.json")
RUNS_DIR = os.path.join(OUTPUT_DIR, "runs")
os.makedirs(RUNS_DIR, exist_ok=True)


def save_json_record(path, record):
    """Atomically persist a JSON analysis record."""
    temporary_path = None

    try:
        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            dir=os.path.dirname(path),
            suffix=".tmp",
            delete=False
        ) as temporary_file:
            json.dump(record, temporary_file)
            temporary_file.flush()
            os.fsync(temporary_file.fileno())
            temporary_path = temporary_file.name

        os.replace(temporary_path, path)
    finally:
        if temporary_path and os.path.exists(temporary_path):
            os.remove(temporary_path)


# ==========================================
# HOME ROUTE
# ==========================================

@app.route("/", methods=["GET"])
def home():

    return jsonify({
        "message": "Welcome to WasteWatch GIS API",
        "application": "WasteWatch GIS",
        "status": "running"
    })


# ==========================================
# HEALTH CHECK
# ==========================================

@app.route("/api/health", methods=["GET"])
def health():

    try:

        database_result = test_connection()

        return jsonify({
            "application": "WasteWatch GIS",
            "backend": "online",
            "database": "connected",
            "database_name": database_result[0],
            "postgis": database_result[1]
        })

    except Exception as error:

        return jsonify({
            "application": "WasteWatch GIS",
            "backend": "online",
            "database": "connection_failed",
            "error": str(error)
        }), 500


# ==========================================
# GET AVAILABLE ANALYSIS PROFILES
# ==========================================

@app.route("/api/analysis/profiles", methods=["GET"])
def get_analysis_profiles():

    return jsonify({
        "status": "success",
        "profiles": PROFILES,
        "custom_weights_supported": True,
        "criteria": [
            "water",
            "residential",
            "roads",
            "population",
            "landuse"
        ]
    })


# ==========================================
# GET LATEST SUCCESSFUL ANALYSIS
# ==========================================

@app.route("/api/analysis/latest", methods=["GET"])
def get_latest_analysis():

    if not os.path.isfile(LATEST_ANALYSIS_FILE):
        return jsonify({
            "status": "success",
            "latest": None
        }), 200

    try:
        with open(LATEST_ANALYSIS_FILE, "r", encoding="utf-8") as result_file:
            latest = json.load(result_file)

        return jsonify({
            "status": "success",
            "latest": latest
        }), 200

    except (OSError, json.JSONDecodeError):
        app.logger.exception("Could not read the saved latest analysis.")
        return jsonify({
            "status": "error",
            "message": "The saved latest assessment could not be read."
        }), 500


@app.route("/api/analysis/runs/<run_id>", methods=["GET"])
def get_analysis_run(run_id):
    try:
        canonical_run_id = str(uuid.UUID(run_id))
    except (ValueError, AttributeError):
        return jsonify({"status": "error", "message": "Invalid analysis run identifier."}), 400

    run_path = os.path.join(RUNS_DIR, f"{canonical_run_id}.json")
    if not os.path.isfile(run_path):
        # Backward compatibility for the pre-run-history latest record.
        if os.path.isfile(LATEST_ANALYSIS_FILE):
            try:
                with open(LATEST_ANALYSIS_FILE, "r", encoding="utf-8") as result_file:
                    latest = json.load(result_file)
                if latest.get("results", {}).get("analysis_run_id") == canonical_run_id:
                    return jsonify({"status": "success", "analysis": latest}), 200
            except (OSError, json.JSONDecodeError):
                app.logger.exception("Could not check the legacy latest assessment record.")
        return jsonify({"status": "error", "message": "This assessment run is not available."}), 404
    try:
        with open(run_path, "r", encoding="utf-8") as result_file:
            record = json.load(result_file)
        return jsonify({"status": "success", "analysis": record}), 200
    except (OSError, json.JSONDecodeError):
        app.logger.exception("Could not read the requested assessment run.")
        return jsonify({"status": "error", "message": "The saved assessment could not be read."}), 500


# ==========================================
# RUN SUITABILITY ANALYSIS
# ==========================================

@app.route("/api/analysis/run", methods=["POST"])
def run_suitability_analysis():

    try:

        # Receive JSON data from the frontend
        data = request.get_json(silent=True)

        if not isinstance(data, dict):
            return jsonify({
                "status": "error",
                "message": "A valid JSON request body is required."
            }), 400

        # Read selected profile
        profile = data.get("profile", "balanced")

        if not isinstance(profile, str):
            return jsonify({
                "status": "error",
                "message": "Profile must be a string."
            }), 400

        profile = profile.lower().strip()

        minimum_area_ha = data.get("minimum_area_ha", 0)
        if isinstance(minimum_area_ha, bool) or not isinstance(minimum_area_ha, (int, float)) or not math.isfinite(minimum_area_ha) or minimum_area_ha < 0:
            return jsonify({"status": "error", "message": "Minimum candidate area must be a finite non-negative number of hectares."}), 400

        analysis_run_id = str(uuid.uuid4())

        # Custom weighting analysis
        if profile == "custom":

            custom_weights = data.get("weights")

            if custom_weights is None:
                return jsonify({
                    "status": "error",
                    "message": (
                        "Custom weights are required "
                        "when using the custom profile."
                    )
                }), 400

            result = run_analysis(
                custom_weights=custom_weights,
                run_id=analysis_run_id,
            )

        # Predefined weighting analysis
        else:

            if profile not in PROFILES:
                return jsonify({
                    "status": "error",
                    "message": "Invalid analysis profile.",
                    "available_profiles": list(PROFILES.keys())
                }), 400

            result = run_analysis(
                profile=profile,
                run_id=analysis_run_id,
            )

        try:
            from extract_candidate_areas import extract_candidate_areas

            candidate_areas = extract_candidate_areas(
                classification_path=result["outputs"]["classification_raster"],
                suitability_path=result["outputs"]["suitability_raster"],
                exclusion_path=EXCLUSION_MASK,
                profile=result["profile"],
                run_id=analysis_run_id,
                weights=result["weights"],
                criterion_paths=RASTERS,
                minimum_area_ha=minimum_area_ha,
            )
        except Exception as candidate_error:
            app.logger.exception("Suitability completed but candidate extraction failed.")
            candidate_areas = {
                "status": "failed",
                "features": [],
                "summary": None,
                "message": (
                    "Suitability assessment completed successfully, but candidate areas "
                    f"could not be extracted: {candidate_error}"
                ),
            }

        # Convert local raster paths into API download links
        output_links = {}

        for output_name, output_path in result["outputs"].items():

            filename = os.path.basename(output_path)

            output_links[output_name] = url_for(
                "download_analysis",
                filename=filename,
                _external=True
            )

        # Return analysis results to frontend
        response = {
            "status": "success",
            "message": "Suitability analysis completed successfully.",
            "results": {
                "analysis_run_id": analysis_run_id,
                "minimum_candidate_area_ha": minimum_area_ha,
                "profile": result["profile"],
                "weights": result["weights"],
                "valid_cells": result["valid_cells"],
                "missing_landuse_cells": (
                    result["missing_landuse_cells"]
                ),
                "exclusion_mask_excluded_cells": result["exclusion_mask_excluded_cells"],
                "statistics": result["statistics"],
                "classification_counts": (
                    result["classification_counts"]
                ),
                "outputs": output_links,
                "candidate_areas": candidate_areas
            }
        }

        # Persist only after the analysis completed and its output links are ready.
        latest_record = {
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "results": response["results"]
        }
        save_json_record(os.path.join(RUNS_DIR, f"{analysis_run_id}.json"), latest_record)
        save_json_record(LATEST_ANALYSIS_FILE, latest_record)

        return jsonify(response), 200

    except ValueError as error:

        return jsonify({
            "status": "error",
            "message": str(error)
        }), 400

    except FileNotFoundError as error:

        return jsonify({
            "status": "error",
            "message": str(error)
        }), 500

    except Exception as error:

        app.logger.exception(
            "Suitability analysis failed."
        )

        return jsonify({
            "status": "error",
            "message": "An unexpected error occurred during analysis."
        }), 500


# ==========================================
# DOWNLOAD ANALYSIS OUTPUTS
# ==========================================

@app.route(
    "/api/analysis/download/<path:filename>",
    methods=["GET"]
)
def download_analysis(filename):

    legacy_files = {
        "Lilongwe_Balanced_Suitability.tif",
        "Lilongwe_Balanced_Classes.tif",

        "Lilongwe_Environmental_Suitability.tif",
        "Lilongwe_Environmental_Classes.tif",

        "Lilongwe_Accessibility_Suitability.tif",
        "Lilongwe_Accessibility_Classes.tif",

        "Lilongwe_Custom_Suitability.tif",
        "Lilongwe_Custom_Classes.tif",

        "Lilongwe_Landuse_Missing_Mask.tif"
    }

    run_scoped_pattern = re.compile(
        r"^Lilongwe_(?:Balanced|Environmental|Accessibility|Custom)_[0-9a-f-]{36}_(?:Suitability|Classes)\.tif$"
    )
    is_run_scoped_mask = re.fullmatch(r"Lilongwe_Landuse_Missing_Mask_[0-9a-f-]{36}\.tif", filename)
    if filename not in legacy_files and not run_scoped_pattern.fullmatch(filename) and not is_run_scoped_mask:
        return jsonify({
            "status": "error",
            "message": "Requested output file is not allowed."
        }), 403

    if not os.path.isfile(
        os.path.join(OUTPUT_DIR, filename)
    ):
        return jsonify({
            "status": "error",
            "message": "Requested analysis output was not found."
        }), 404

    return send_from_directory(
        OUTPUT_DIR,
        filename,
        as_attachment=True
    )


# ==========================================
# START APPLICATION
# ==========================================

if __name__ == "__main__":

    app.run(
        debug=True,
        port=5000
    )
