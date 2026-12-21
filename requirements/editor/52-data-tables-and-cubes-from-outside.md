# Section 52: Data tables and cubes, from outside sources too

Part of the editor requirements: [README.md](README.md) says how they are kept.

```gql-part
(section_52:Section {num: '52', title: 'Data tables and cubes, from outside sources too'}),
(data_tables_design:Requirement {section: '52', slice: 10, level: 'must', rule: 'Before any of this section is built, a design note must compare ways for a graph to refer to a table or cube of data, such as a CSV, a spreadsheet, a database query or an analytics cube, and how to cache or link each when it comes from outside, and Roger must pick one (Roger, 19 Oct 2026).'}),
(data_set_reference:Requirement {section: '52', slice: 10, level: 'should', rule: 'A graph should refer to a table or cube by a short named reference that says where it lives and which version it is, and should be able to point at a row, a column, a measure or a cell inside it, never copying the whole data set into the note (text_is_the_store).'}),
(data_set_linked_or_kept:Requirement {section: '52', slice: 10, level: 'should', rule: 'For each outside data set, the user should choose to keep it linked, fetched again only when they ask, or to keep a snapshot, a frozen copy saved as a file beside the note, as an import does today (db_import_on_request).'}),
(data_set_cache:Requirement {section: '52', slice: 10, level: 'should', rule: 'A fetched data set should be kept in a local cache that records where it came from and when, the drawing showing its age, so a graph still opens offline and says when its data is old or missing (gql_file_missing).'}),
(data_set_access:Requirement {section: '52', slice: 10, level: 'must', rule: 'Fetching an outside data set must happen only when the user asks, reach only the sources they pick, use the host\'s sign-in, keep no password or token in a note, and refuse to bring data above the classification the note allows.'}),
(data_set_allowed_places:Requirement {section: '52', slice: 10, level: 'must', layer: 'semantic model', rule: 'Any place a note names must resolve only inside the vault (not its config folder), or inside a folder or web address the person allowed on this device. That covers a data set file, a shared Lists or Numbers file, a use source, an icon and a theme. The allow-list must be kept per device, outside the vault, and never synced or shipped with a vault. One core check must take the host\'s fully resolved real path and compare it segment by segment after Unicode normalising; every host and the Python reader must use it, and the path is resolved and read in one step. A redirect that leaves an allowed address must be refused. Anything else outside must be refused with the reason, never echoing a real path from outside the vault. Web data keeps data_set_access, https only (docs/design/semantic-layers.md).'}),
(test_data_tables_design:Test {proves: 'the design note is in the wiki, compares the ways to refer to, cache and link a data set, and records the way Roger picked', file: 'test/data-tables-design.test.js', where: 'repo', status: 'written'}),
(test_data_set_reference:Test {proves: 'a reference names a data set and its version, and a row, column, measure or cell in it, and the note holds the reference, never the data', file: 'packages/core/test/data-set-reference.test.js', where: 'repo', status: 'written'}),
(test_data_set_linked_or_kept:Test {proves: 'a linked data set is fetched again only when asked, and a snapshot is a file beside the note that never changes on its own', file: 'packages/core/test/data-set-kept.test.js', where: 'repo', status: 'partial'}),
(test_data_set_cache:Test {proves: 'the cache records the source and time of each fetch, the drawing shows the age, and with no network the graph opens and says the data is old or missing', file: 'packages/core/test/data-set-cache.test.js', where: 'repo', status: 'partial'}),
(test_data_set_access:Test {proves: 'nothing is fetched until asked, only picked sources are reached, no secret is written to a note, and data above the note\'s classification is refused with the reason', file: 'packages/core/test/data-set-access.test.js', where: 'repo', status: 'written'}),
(test_data_set_allowed_places:Test {proves: 'paths out of the vault, absolute paths, a real symlink on a host, a redirect out of an allowed address, /data against /data-private, Unicode forms and unlisted addresses are refused with the reason, a synced allow-list is never read from a vault, allowed places read, and the Python reader agrees', file: 'test/data-set-allowed-places.test.js', where: 'repo', status: 'planned'}),
(data_set_allowed_places)-[:PART_OF]->(section_52),
(data_set_allowed_places)-[:PROVED_BY]->(test_data_set_allowed_places),
(data_tables_design)-[:PART_OF]->(section_52),
(data_tables_design)-[:PROVED_BY]->(test_data_tables_design),
(data_set_reference)-[:PART_OF]->(section_52),
(data_set_reference)-[:PROVED_BY]->(test_data_set_reference),
(data_set_linked_or_kept)-[:PART_OF]->(section_52),
(data_set_linked_or_kept)-[:PROVED_BY]->(test_data_set_linked_or_kept),
(data_set_cache)-[:PART_OF]->(section_52),
(data_set_cache)-[:PROVED_BY]->(test_data_set_cache),
(data_set_access)-[:PART_OF]->(section_52),
(data_set_access)-[:PROVED_BY]->(test_data_set_access),
```
