<script setup lang="ts">
// The credit for the scenery's data (the places' own streets and trees, and what is streamed), with
// the way to each licence. OpenStreetMap's has to show without being asked for, so it is on the start
// menu's first screen; full: every source, for the list of maps (todo/geodata.md). The same names go
// beside the files (geodata osmLicence.ts).
import { t } from '../i18n';

defineProps<{ full?: boolean }>();
</script>

<template>
  <span>{{ t.mapDataCredit }}
    <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors (ODbL)</a> ·
    <a href="https://openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a>
    <template v-if="full"><br>{{ t.distantCredit }}
      <a href="https://s2maps.eu" target="_blank" rel="noopener">Sentinel-2 cloudless, EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016)</a> ·
      <a href="https://esa-worldcover.org" target="_blank" rel="noopener">© ESA WorldCover project 2021 (contains modified Copernicus Sentinel data 2021)</a> ·
      <a href="https://doi.org/10.5281/zenodo.3939050" target="_blank" rel="noopener">Copernicus Global Land Cover 2019, Buchhorn et al.</a> ·
      <a href="https://opendata.dc.gov/" target="_blank" rel="noopener">Washington: District of Columbia Office of Planning / CyberCity 3D (buildings, 2013), Office of Tax and Revenue (walls), Office of the Chief Technology Officer (photo, 2025; bridges) and District Department of Transportation, Urban Forestry Division (trees)</a> ·
      <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a> ·
      <a href="https://www.swisstopo.admin.ch/en/conditions-geodata" target="_blank" rel="noopener">Zurich: Source: Federal Office of Topography swisstopo</a> ·
      <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener">Terrain Tiles, Mapzen</a>
      <br>{{ t.cityCredit }}
      <a href="https://www.bostonplans.org/3d-data-maps" target="_blank" rel="noopener">City of Boston (PDDL)</a> ·
      <a href="https://data.sf.gov/d/ynuv-fyni" target="_blank" rel="noopener">City and County of San Francisco (PDDL)</a> ·
      <a href="https://www.usgs.gov/3d-elevation-program" target="_blank" rel="noopener">USGS 3D Elevation Program</a> ·
      <a href="https://github.com/tiltshift-maps/tiltshift" target="_blank" rel="noopener">Tiltshift, © 2026 Tiltshift contributors (MIT)</a>
    </template></span>
</template>

<style scoped>
a { color: inherit; }
</style>
