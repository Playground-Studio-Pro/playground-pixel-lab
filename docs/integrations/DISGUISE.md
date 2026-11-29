# disguise (d3 / Designer)

**Status: no exporter.** Pixel Lab writes no disguise file. The brief allowed one only if disguise's official
documentation gives the exact format of a CSV or table that carries screen or feed mapping data. On 2026-11-28 it
didn't, as far as we could find.

## What the official docs say

Read on help.disguise.one, 2026-11-28:

- [Importing & Exporting Feed Scenes](https://help.disguise.one/designer/feed-outputs/import-export-feed-scenes)
  says feed scenes can be made in a `.csv` file and imported from a table. It describes the menus only. It gives no
  columns, column order, header row, delimiter, units or example rows.
- [Feed Mapping](https://help.disguise.one/designer/mapping/mapping-types/feed-mapping) names two fields of a feed
  rectangle table, "Screen Name" (the feed rectangle's name) and "Head" (the output slot number). Its example table is
  an image. Export writes the table to a table folder in the project, and "Import from table" needs that folder.
  Nothing on the page says which other columns exist, their order, or whether rectangles are in pixels or normalised
  units.
- [DMX Table Screens](https://help.disguise.one/designer/stage-setup/dmx-screens-lights/dmx-screens/dmx-table-screens)
  is about DMX pixel fixtures, not LED screens or feed mapping.

Caveat: the two pages were read through an automated fetch that returned part of each page verbatim and the rest as a
summary. The feed-mapping example table image was not read. Absence here means "not found on these pages", not
"undocumented everywhere".

## What would unblock it

One of:

1. A disguise page, or a file exported by Designer with its version, that shows every column of the feed rectangle
   table with units (source rectangle on the screen, destination on the output, in pixels or 0–1).
2. A real Designer project's exported feed table from Playground, with the version, to test against. Even then, the
   column meaning must come from disguise's docs or support, not from guessing at the numbers.

Until then, the Resolume path ([RESOLUME](RESOLUME.md)) and the PNG/SVG pixel maps are the outputs. A pixel map PNG
can be used in Designer by hand.
