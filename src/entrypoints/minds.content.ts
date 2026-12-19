// SPDX-License-Identifier: GPL-3.0-or-later
import { defineContentScript } from "wxt/utils/define-content-script";
import mindsAdapter from "../adapters/minds";
import { matchPatternsForSite } from "../shared/sites";
import { contentEntryMain } from "../ui/content-entry";

export default defineContentScript({
  matches: matchPatternsForSite("minds"),
  runAt: "document_idle",
  main: () => contentEntryMain(mindsAdapter),
});
