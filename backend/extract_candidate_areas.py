"""Extract connected High and Very High screening areas from output rasters."""

import os

import geopandas as gpd
import numpy as np
import rasterio
from rasterio.features import shapes
from shapely import make_valid
from shapely.geometry import shape
from shapely.ops import unary_union


BASE_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_DIR = os.path.abspath(os.path.join(BASE_DIR, ".."))
BOUNDARY_DIR = os.path.join(
    PROJECT_DIR, "data", "boundaries", "cod_ab_mwi", "shapefiles"
)
TRADITIONAL_AUTHORITY_FILE = os.path.join(
    BOUNDARY_DIR, "mwi_admin3.shp"
)
DISTRICT_FILE = os.path.join(BOUNDARY_DIR, "mwi_admin2.shp")
REGION_FILE = os.path.join(BOUNDARY_DIR, "mwi_admin1.shp")

GEOGRAPHIC_DATA_SOURCE = (
    "OCHA Field Information Services, Malawi COD-AB version 02 "
    "(source: Malawi National Statistics Office), valid 2023-04-05"
)
GEOGRAPHIC_DATA_SOURCE_URL = "https://data.humdata.org/dataset/cod-ab-mwi"


def _label_components_eight_neighbour(binary_mask):
    """Label foreground cells using 8-neighbour connectivity."""
    height, width = binary_mask.shape
    labels = np.zeros(binary_mask.shape, dtype=np.uint32)
    next_label = 0

    for start_row, start_col in zip(*np.nonzero(binary_mask)):
        if labels[start_row, start_col] != 0:
            continue

        next_label += 1
        labels[start_row, start_col] = next_label
        pending = [(int(start_row), int(start_col))]

        while pending:
            row, col = pending.pop()
            for row_offset in (-1, 0, 1):
                neighbour_row = row + row_offset
                if neighbour_row < 0 or neighbour_row >= height:
                    continue
                for col_offset in (-1, 0, 1):
                    if row_offset == 0 and col_offset == 0:
                        continue
                    neighbour_col = col + col_offset
                    if neighbour_col < 0 or neighbour_col >= width:
                        continue
                    if (
                        binary_mask[neighbour_row, neighbour_col]
                        and labels[neighbour_row, neighbour_col] == 0
                    ):
                        labels[neighbour_row, neighbour_col] = next_label
                        pending.append((neighbour_row, neighbour_col))

    return labels, next_label


def _load_aligned_rasters(classification_path, suitability_path, exclusion_path):
    with rasterio.open(classification_path) as classes_src:
        classes = classes_src.read(1)
        profile = classes_src.profile.copy()
        transform = classes_src.transform
        crs = classes_src.crs
        class_nodata = classes_src.nodata

    if crs is None or crs.to_epsg() != 32736:
        raise ValueError("Classification raster must use EPSG:32736 for area calculations.")

    with rasterio.open(suitability_path) as score_src:
        scores = score_src.read(1).astype(np.float64)
        if (
            score_src.shape != classes.shape
            or score_src.transform != transform
            or score_src.crs != crs
        ):
            raise ValueError("Suitability score raster does not align with the classification raster.")
        score_nodata = score_src.nodata

    with rasterio.open(exclusion_path) as exclusion_src:
        exclusion = exclusion_src.read(1)
        if (
            exclusion_src.shape != classes.shape
            or exclusion_src.transform != transform
            or exclusion_src.crs != crs
        ):
            raise ValueError("Exclusion mask does not align with the classification raster.")

    eligible = np.isin(classes, (4, 5)) & (exclusion == 0)
    if class_nodata is not None:
        eligible &= classes != class_nodata
    eligible &= np.isfinite(scores)
    if score_nodata is not None:
        eligible &= scores != score_nodata

    return classes, scores, eligible, profile


def _load_boundary_layers(boundary_dir):
    layers = []
    errors = []
    for filename, name_field, type_label in (
        ("mwi_admin3.shp", "adm3_name", "ADM3 administrative unit"),
        ("mwi_admin2.shp", "adm2_name", "District"),
        ("mwi_admin1.shp", "adm1_name", "Region"),
    ):
        boundary_path = os.path.join(boundary_dir, filename)
        if not os.path.isfile(boundary_path):
            errors.append(f"{filename}: boundary layer file is missing")
            continue
        try:
            boundaries = gpd.read_file(boundary_path)
            if boundaries.crs is None:
                raise ValueError("source has no CRS")
            if name_field not in boundaries.columns:
                raise ValueError(f"source is missing its {name_field} name field")
            boundaries = boundaries.to_crs("EPSG:32736")
            layers.append((boundaries, boundaries.sindex, name_field, type_label))
        except Exception as error:
            errors.append(f"{filename}: {error}")
    return layers, errors


def _overlap_names(candidate_geometry, candidate_area_ha, boundaries, spatial_index, name_field, type_label):
    if boundaries.empty:
        return []
    possible_indexes = list(spatial_index.intersection(candidate_geometry.bounds))
    overlaps = []

    for index in possible_indexes:
        row = boundaries.iloc[index]
        boundary_geometry = row.geometry
        if boundary_geometry is None or boundary_geometry.is_empty:
            continue
        if not boundary_geometry.is_valid:
            boundary_geometry = make_valid(boundary_geometry)
        overlap_area = candidate_geometry.intersection(boundary_geometry).area
        if overlap_area <= 0:
            continue

        source_name = row.get(name_field)
        if source_name is None or not str(source_name).strip():
            continue

        code_field = {
            "ADM3 administrative unit": "adm3_pcode",
            "District": "adm2_pcode",
            "Region": "adm1_pcode",
        }[type_label]
        overlaps.append({
            "name": str(source_name),
            "type": type_label,
            "code": str(row[code_field]) if code_field in row and row[code_field] else None,
            "source": GEOGRAPHIC_DATA_SOURCE,
            "source_url": GEOGRAPHIC_DATA_SOURCE_URL,
            "overlap_percent": round(overlap_area / (candidate_area_ha * 10000) * 100, 3),
        })

    return sorted(overlaps, key=lambda item: (-item["overlap_percent"], item["name"]))


def extract_candidate_areas(
    classification_path,
    suitability_path,
    exclusion_path,
    profile,
    run_id,
    boundary_dir=BOUNDARY_DIR,
):
    """Return a GeoJSON FeatureCollection and summary, without changing analysis outputs."""
    classes, scores, eligible, raster_profile = _load_aligned_rasters(
        classification_path, suitability_path, exclusion_path
    )

    labels, component_count = _label_components_eight_neighbour(eligible)
    if component_count == 0:
        return {
            "status": "success",
            "features": [],
            "summary": {"candidate_count": 0, "combined_area_ha": 0.0},
            "naming_status": "No eligible High or Very High areas were found.",
        }

    flat_labels = labels.ravel()
    cell_counts = np.bincount(flat_labels, minlength=component_count + 1)
    high_counts = np.bincount(
        flat_labels[classes.ravel() == 4], minlength=component_count + 1
    )
    very_high_counts = np.bincount(
        flat_labels[classes.ravel() == 5], minlength=component_count + 1
    )
    score_sums = np.bincount(
        flat_labels,
        weights=np.where(labels > 0, scores, 0).ravel(),
        minlength=component_count + 1,
    )

    # Give stable per-run IDs in descending component-size order.
    order = sorted(range(1, component_count + 1), key=lambda label: (-cell_counts[label], label))
    relabel = np.zeros(component_count + 1, dtype=np.uint32)
    for new_label, old_label in enumerate(order, start=1):
        relabel[old_label] = new_label
    labels = relabel[labels]

    projected_geometries = {}
    for geometry_mapping, value in shapes(
        labels,
        mask=labels > 0,
        transform=raster_profile["transform"],
        connectivity=8,
    ):
        projected_geometries.setdefault(int(value), []).append(shape(geometry_mapping))

    cell_counts = cell_counts[order]
    high_counts = high_counts[order]
    very_high_counts = very_high_counts[order]
    score_sums = score_sums[order]

    features = []
    combined_area_ha = 0.0
    boundary_layers, boundary_errors = _load_boundary_layers(boundary_dir)

    for label, parts in projected_geometries.items():
        geometry = unary_union(parts)
        if not geometry.is_valid:
            geometry = make_valid(geometry)
        if geometry.is_empty:
            continue

        area_ha = geometry.area / 10000.0
        if area_ha <= 0:
            continue

        index = label - 1
        cell_count = int(cell_counts[index])
        mean_score = float(score_sums[index] / cell_count) if cell_count else None
        geographic_names = []

        for boundaries, spatial_index, name_field, name_type in boundary_layers:
            try:
                geographic_names.extend(_overlap_names(
                    geometry,
                    area_ha,
                    boundaries,
                    spatial_index,
                    name_field,
                    name_type,
                ))
            except Exception as error:  # Preserve extracted geometry when naming data are unavailable.
                boundary_errors.append(f"{name_type}: {error}")

        adm3_names = [entry for entry in geographic_names if entry["type"] == "ADM3 administrative unit"]
        primary_name = (adm3_names or geographic_names)
        primary_name = primary_name[0] if primary_name else None

        feature_geometry = gpd.GeoSeries([geometry], crs="EPSG:32736").to_crs("EPSG:4326").iloc[0]
        features.append({
            "type": "Feature",
            "geometry": feature_geometry.__geo_interface__,
            "properties": {
                "candidate_id": f"Candidate {label}",
                "geographic_name": primary_name["name"] if primary_name else None,
                "geographic_name_type": primary_name["type"] if primary_name else None,
                "geographic_names": geographic_names,
                "geographic_data_source": GEOGRAPHIC_DATA_SOURCE if geographic_names else None,
                "area_ha": round(area_ha, 3),
                "total_contributing_cells": cell_count,
                "high_cells": int(high_counts[index]),
                "very_high_cells": int(very_high_counts[index]),
                "mean_suitability_score": round(mean_score, 3) if mean_score is not None else None,
                "analysis_profile": profile,
                "analysis_run_id": run_id,
            },
        })
        combined_area_ha += area_ha

    naming_status = "Names assigned from intersecting verified COD-AB administrative boundaries."
    if boundary_errors:
        naming_status = "Some geographic name layers were unavailable; candidate geometries were retained."
    unnamed_count = sum(1 for feature in features if not feature["properties"]["geographic_names"])
    if unnamed_count:
        naming_status += f" {unnamed_count} candidate(s) have no positive-area boundary overlap and remain unnamed."

    features.sort(key=lambda feature: int(feature["properties"]["candidate_id"].split()[-1]))

    return {
        "status": "success",
        "features": features,
        "summary": {
            "candidate_count": len(features),
            "combined_area_ha": round(combined_area_ha, 3),
            "connectivity": 8,
            "included_classes": ["High", "Very High"],
            "minimum_area_filter_ha": None,
        },
        "naming_status": naming_status,
        "naming_errors": boundary_errors,
        "geographic_data_source": GEOGRAPHIC_DATA_SOURCE,
        "geographic_data_source_url": GEOGRAPHIC_DATA_SOURCE_URL,
    }
