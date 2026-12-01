# Malawi COD-AB boundaries

## Provenance

- **Dataset:** Malawi - Subnational Administrative Boundaries (COD-AB), version 02
- **Publisher:** OCHA Field Information Services Section (FISS), through the Humanitarian Data Exchange (HDX)
- **Source attribution in the dataset documentation:** Malawi National Statistics Office / Malawi Spatial Data Platform
- **Dataset page:** https://data.humdata.org/dataset/cod-ab-mwi
- **HDX resource:** `mwi_admin_boundaries.shp.zip` (resource ID `d0a808c1-4ed6-48b3-ba71-0f852f77297d`)
- **Download date:** 2026-12-01
- **Dataset temporal notes:** valid for humanitarian use from 2023-04-05; reviewed for accuracy and completeness on 2024-10-04; source boundaries last edited 2018-10-22, according to HDX metadata.
- **License:** Creative Commons Attribution for Intergovernmental Organisations (CC BY-IGO). Preserve attribution and review the license terms before redistributing derived boundary data.
- **Downloaded archive SHA-256:** `7BF25E430F648E487D73DC2ADB47F1656B55DF0CDA9A22AF4F5579A6FC680EED`

## Included layers and checks

The extracted `shapefiles/` folder contains the source and edge-matched layers for administrative levels 0–3, administrative lines, and administrative points. The candidate-name workflow uses the source polygon layers:

- `mwi_admin0.shp`: 1 Malawi country polygon.
- `mwi_admin1.shp`: 3 region polygons.
- `mwi_admin2.shp`: 32 district/city polygons, including the Lilongwe and Lilongwe City units.
- `mwi_admin3.shp`: 433 level-3 administrative units. This level includes Traditional Authorities in rural districts and named units such as city areas and wards elsewhere; the application therefore labels these generically as **ADM3 administrative unit** rather than assuming every feature is a Traditional Authority.

All four polygon layers were read and verified in the project with CRS EPSG:4326. Their Malawi-wide bounds contain the WasteWatch analysis raster footprint. The raster footprint overlaps the Lilongwe, Lilongwe City, and Dowa districts and multiple level-3 units. Candidate names must still be assigned by geometric overlap with the candidate itself, not from the raster bounding box.

Relevant source attributes include `adm1_name`/`adm1_pcode`, `adm2_name`/`adm2_pcode`, and `adm3_name`/`adm3_pcode`, plus parent-level names and codes, `valid_on`, `valid_to`, `version`, `area_sqkm`, and centroid coordinates. The intersection output retains the name, administrative-unit type, P-code, source URL, and candidate-area overlap percentage for every positive-area intersection.

The `_em` layers are edge-matched variants; the current implementation uses the non-`_em` polygon layers and retains the source geometries for candidate intersection.
