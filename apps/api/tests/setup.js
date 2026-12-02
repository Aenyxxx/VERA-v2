// Every API test reads the small PSGC fixture (tests/fixtures/psgc) instead of the full committed data (decision 46);
// psgc-data.test.js checks the real files in apps/api/data/psgc directly.
import path from "node:path";

import { useGeoDataDir } from "../src/modules/geo/geo.data.js";

useGeoDataDir(path.join(import.meta.dirname, "fixtures/psgc"));
