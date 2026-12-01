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


SUITABILITY_CLASSES = {
    1: ("Very Low", "VL"),
    2: ("Low", "L"),
    3: ("Moderate", "M"),
    4: ("High", "H"),
    5: ("Very High", "VH"),
}


def _load_aligned_rasters(classification_path, suitability_path, exclusion_path, criterion_paths):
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

    criteria = {}
    for name, path in criterion_paths.items():
        with rasterio.open(path) as criterion_src:
            if (
                criterion_src.shape != classes.shape
                or criterion_src.transform != transform
                or criterion_src.crs != crs
            ):
                raise ValueError(f"{name} suitability raster does not align with the classification raster.")
            values = criterion_src.read(1).astype(np.float64)
            valid = np.isfinite(values)
            if criterion_src.nodata is not None:
                valid &= values != criterion_src.nodata
            criteria[name] = (values, valid)
        if (
            exclusion_src.shape != classes.shape
            or exclusion_src.transform != transform
            or exclusion_src.crs != crs
        ):
            raise ValueError("Exclusion mask does not align with the classification raster.")

    eligible = np.isin(classes, tuple(SUITABILITY_CLASSES)) & (exclusion == 0)
    if class_nodata is not None:
        eligible &= classes != class_nodata
    eligible &= np.isfinite(scores)
    if score_nodata is not None:
        eligible &= scores != score_nodata

    return classes, scores, eligible, profile, criteria


def _criterion_statistics(labels, criteria, weights, scores):
    """Aggregate zonal values once for all polygons using the model's weighting rule."""
    label_values = labels.ravel()
    candidate_count = int(labels.max())
    cell_counts = np.bincount(label_values, minlength=candidate_count + 1)
    score_sums = np.bincount(
        label_values,
        weights=np.where(labels > 0, scores, 0).ravel(),
        minlength=candidate_count + 1,
    )
    available_weight = np.zeros(labels.shape, dtype=np.float64)
    for name, (_, valid) in criteria.items():
        weight = float(weights.get(name, 0))
        if weight > 0:
            available_weight[(labels > 0) & valid] += weight

    stats_by_label = {label: {} for label in range(1, candidate_count + 1)}
    for name, (values, valid) in criteria.items():
        selected = (labels > 0) & valid
        selected_flat = selected.ravel()
        valid_counts = np.bincount(label_values[selected_flat], minlength=candidate_count + 1)
        score_totals = np.bincount(
            label_values[selected_flat],
            weights=values.ravel()[selected_flat],
            minlength=candidate_count + 1,
        )
        weight = float(weights.get(name, 0))
        contribution_mask = selected & (available_weight > 0) & (weight > 0)
        contribution_values = np.zeros(labels.shape, dtype=np.float64)
        contribution_values[contribution_mask] = (
            values[contribution_mask] * weight / available_weight[contribution_mask]
        )
        contributions = np.bincount(
            label_values,
            weights=contribution_values.ravel(),
            minlength=candidate_count + 1,
        )

        for label in range(1, candidate_count + 1):
            cell_total = int(cell_counts[label])
            valid_count = int(valid_counts[label])
            mean_score = float(score_totals[label] / valid_count) if valid_count else None
            mean_contribution = float(contributions[label] / cell_total) if cell_total else 0.0
            stats_by_label[label][name] = {
                "mean_suitability_score": round(mean_score, 3) if mean_score is not None else None,
                "weight_percent": weight,
                "mean_weighted_contribution": round(mean_contribution, 3),
                "valid_cells": valid_count,
                "total_cells": cell_total,
                "coverage_percent": round(valid_count / cell_total * 100, 3) if cell_total else 0,
                "interpretation": (
                    "More favourable in this model" if mean_score is not None and mean_score >= 60
                    else "Mixed in this model" if mean_score is not None and mean_score >= 40
                    else "Less favourable in this model" if mean_score is not None
                    else "No valid criterion values in this area"
                ),
            }
    return stats_by_label, cell_counts, score_sums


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
    weights=None,
    criterion_paths=None,
    boundary_dir=BOUNDARY_DIR,
    minimum_area_ha=0,
):
    """Extract connected regions for each classified score and summarize criteria."""
    criterion_paths = criterion_paths or {}
    weights = weights or {}
    minimum_area_ha = float(minimum_area_ha)
    classes, scores, eligible, raster_profile, criteria = _load_aligned_rasters(
        classification_path, suitability_path, exclusion_path, criterion_paths
    )

    labels = np.zeros(classes.shape, dtype=np.uint32)
    components = []
    next_label = 1
    for class_code, (class_name, class_prefix) in SUITABILITY_CLASSES.items():
        class_labels, component_count = _label_components_eight_neighbour(
            eligible & (classes == class_code)
        )
        cell_counts = np.bincount(class_labels.ravel(), minlength=component_count + 1)
        ordered_labels = sorted(
            range(1, component_count + 1),
            key=lambda label: (-cell_counts[label], label),
        )
        for rank, label in enumerate(ordered_labels, start=1):
            labels[class_labels == label] = next_label
            components.append({
                "label": next_label,
                "class_code": class_code,
                "class_name": class_name,
                "class_prefix": class_prefix,
                "rank": rank,
                "cell_count": int(cell_counts[label]),
            })
            next_label += 1

    if not components:
        return {
            "status": "success",
            "schema_version": 2,
            "features": [],
            "summary": {"candidate_count": 0, "combined_area_ha": 0.0, "counts_by_class": {name: 0 for name, _ in SUITABILITY_CLASSES.values()}, "minimum_area_filter_ha": minimum_area_ha, "total_candidates_before_filtering": 0, "candidates_excluded_by_threshold": 0, "candidates_remaining": 0},
            "naming_status": "No classified areas were available for extraction.",
        }

    features = []
    combined_area_ha = 0.0
    total_candidates_before_filtering = 0
    candidates_excluded_by_threshold = 0
    boundary_layers, boundary_errors = _load_boundary_layers(boundary_dir)

    geometries_by_label = {}
    for geometry_mapping, value in shapes(
        labels,
        mask=labels > 0,
        transform=raster_profile["transform"],
        connectivity=8,
    ):
        geometries_by_label.setdefault(int(value), []).append(shape(geometry_mapping))
    criterion_stats, aggregated_cell_counts, score_sums = _criterion_statistics(
        labels, criteria, weights, scores
    )

    counts_by_class = {name: 0 for name, _ in SUITABILITY_CLASSES.values()}
    for component in components:
        label = component["label"]
        geometry = unary_union(geometries_by_label[label])
        if not geometry.is_valid:
            geometry = make_valid(geometry)
        if geometry.is_empty:
            continue

        area_ha = geometry.area / 10000.0
        if area_ha <= 0:
            continue
        total_candidates_before_filtering += 1
        if area_ha < minimum_area_ha:
            candidates_excluded_by_threshold += 1
            continue

        cell_count = int(aggregated_cell_counts[label])
        mean_score = float(score_sums[label] / cell_count) if cell_count else None
        candidate_criteria = criterion_stats[label]
        contribution_total = sum(
            item["mean_weighted_contribution"] or 0
            for item in candidate_criteria.values()
        )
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
        class_name = component["class_name"]
        class_prefix = component["class_prefix"]
        counts_by_class[class_name] += 1

        feature_geometry = gpd.GeoSeries([geometry], crs="EPSG:32736").to_crs("EPSG:4326").iloc[0]
        features.append({
            "type": "Feature",
            "geometry": feature_geometry.__geo_interface__,
            "properties": {
                "candidate_id": f"{class_prefix}-{component['rank']:03d}",
                "suitability_class": class_name,
                "suitability_class_code": component["class_code"],
                "geographic_name": primary_name["name"] if primary_name else None,
                "geographic_name_type": primary_name["type"] if primary_name else None,
                "geographic_names": geographic_names,
                "geographic_data_source": GEOGRAPHIC_DATA_SOURCE if geographic_names else None,
                "area_ha": round(area_ha, 3),
                "total_contributing_cells": cell_count,
                "high_cells": cell_count if class_name == "High" else 0,
                "very_high_cells": cell_count if class_name == "Very High" else 0,
                "mean_suitability_score": round(mean_score, 3) if mean_score is not None else None,
                "criterion_statistics": candidate_criteria,
                "criterion_contributions_sum": round(contribution_total, 3),
                "criterion_calculation_note": "Per-cell weighted contributions use the same available-weight normalization as the analysis; their candidate-area means sum to the candidate's mean score within raster rounding tolerance.",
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

    features.sort(key=lambda feature: (feature["properties"]["suitability_class_code"], feature["properties"]["candidate_id"]))

    return {
        "status": "success",
        "schema_version": 2,
        "features": features,
        "summary": {
            "candidate_count": len(features),
            "total_candidates_before_filtering": total_candidates_before_filtering,
            "candidates_excluded_by_threshold": candidates_excluded_by_threshold,
            "candidates_remaining": len(features),
            "combined_area_ha": round(combined_area_ha, 3),
            "connectivity": 8,
            "included_classes": list(SUITABILITY_CLASSES.values()),
            "counts_by_class": counts_by_class,
            "minimum_area_filter_ha": minimum_area_ha,
        },
        "naming_status": naming_status,
        "naming_errors": boundary_errors,
        "geographic_data_source": GEOGRAPHIC_DATA_SOURCE,
        "geographic_data_source_url": GEOGRAPHIC_DATA_SOURCE_URL,
    }
