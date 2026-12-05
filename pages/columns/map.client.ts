import { ColumnNavigationMap } from "@macrostrat/map-views";
import {
  MacrostratDataProvider,
  useMacrostratColumns,
} from "@macrostrat/data-provider";
import h from "@macrostrat/hyper";
import { apiV2Prefix, mapboxAccessToken } from "@macrostrat-web/settings";
import { ErrorBoundary } from "@macrostrat/ui-components";
import { useMapStyleOperator } from "@macrostrat/mapbox-react";
import mapboxgl from "mapbox-gl";
import { navigate as vikeNavigate } from "vike/client/router";
import {
  MapSettingsOverlay,
  useInsetMapStyleProps,
} from "~/components/map-settings";

export function ColumnMapContainer(props: {
  columnIDs?: number[] | null;
  projectID?: number | null;
}) {
  return h(
    ErrorBoundary,
    h(
      MacrostratDataProvider,
      { baseURL: apiV2Prefix },
      h(ColumnsMapInner, props)
    )
  );
}

function ColumnsMapInner({
  columnIDs = null,
  projectID = null,
  className,
  inProcess = false,
}) {
  const columnBaseData = useMacrostratColumns(projectID, inProcess) ?? [];

  // No ids means the whole project, not none of it
  let columnData = columnBaseData;
  if (columnIDs != null) {
    columnData = columnBaseData.filter((col) => columnIDs.includes(col.id));
  }

  // The basemap and labels the other column maps share
  const styleProps = useInsetMapStyleProps();

  return h("div", { className }, [
    h(
      ColumnNavigationMap,
      {
        ...styleProps,
        style: { height: "100%" },
        accessToken: mapboxAccessToken,
        onSelectColumn: (col) => {
          if (col == null) return;
          let url = `/columns/${col}`;
          if (projectID != null) {
            url = `/projects/${projectID}` + url;
          }
          vikeNavigate(url);
        },
        columns: columnData,
        projectID,
      },
      h(FitBounds, { columnData })
    ),
    h(MapSettingsOverlay),
  ]);
}

function FitBounds({ columnData }) {
  useMapStyleOperator(
    (map) => {
      if (!map || columnData.length === 0) return;

      // Extract coordinates
      const coords = columnData
        .map(getRepresentativeCoordinate)
        .filter(Boolean);
      if (coords.length === 0) return;

      // Build bounds using the first coordinate
      const bounds = coords.reduce(
        (b, coord) => b.extend(coord),
        new mapboxgl.LngLatBounds(coords[0], coords[0])
      );

      map.fitBounds(bounds, {
        padding: 50,
        duration: 0,
      });
    },
    [columnData]
  );

  return null;
}
function getRepresentativeCoordinate(column) {
  const geom = column.geometry;
  if (geom.type === "Point") {
    return geom.coordinates;
  }
  if (geom.type === "Polygon") {
    return geom.coordinates[0][0];
  }
  return null;
}
