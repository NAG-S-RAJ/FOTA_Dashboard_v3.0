# FOTA Platform 3.0 Dashboard

The dashboard is a static HTML, CSS and JavaScript client for the v3 FOTA
server. It has no frontend build step or package installation.

## Run

Open `login.html` in a browser, or serve this directory as static files:

```sh
python3 -m http.server 5500
```

Open `http://localhost:5500/login.html`. The demo login in `login.html` uses
`admin` / `admin` and browser session storage; it is not production security.
Do not expose this demo login as a production authentication mechanism.

The page scripts currently use `https://fota-server-v3-0.onrender.com` as the
server URL. To use a different backend, update the URL in the individual page
scripts under `static/js/`, including `sgw_traffic.js`. The browser must be able
to reach the backend and its CORS policy must allow the dashboard origin.
The v3 server setup and environment requirements are in
`../../FOTA_Server/FOTA_Server_v3.0/README.md`.

## Pages

| Page | Current features |
| --- | --- |
| Overview (`index.html`) | Connected and pending vehicles, campaign counts and distribution, approval actions, live activity and log download. |
| Vehicles (`registered_tbms.html`) | Vehicle counts and a responsive VIN list with connection status, search, registration, and right-aligned Details and Delete actions on each row. |
| Vehicle details (`vehicle_details.html?vin=...`) | Live connection status and hardware/software manifest inventory, with a decoded text/hex switch. Open using the **Details** action in Vehicles. |
| Packages (`packages.html`) | Browse the GitHub repository, inspect package files, and publish new folders containing `vsp.bin`, `dp.bin`, and `sig.bin`. |
| Create campaign (`createCampaign.html`) | Select VIN, ECU (SGW, SPAAK, or BOTH), and one GitHub package folder; configure initiation, scheduling, retries, and description. No version or firmware inputs. |
| Campaigns (`CampaignHistory.html`) | Filter and inspect campaign status, execute or stop eligible campaigns, and open details. |
| Campaign details (`campaign_details.html`) | Selected package, SGW status/ERC/raw report, timing, retries, history and campaign actions; existing firmware campaigns retain their original details. |
| SGW traffic (`sgw_traffic.html`) | Live SGW packet-summary table with protocol and text filters, selectable decoded details and automatic scrolling when at the bottom. |

## Vehicle Inventory

Select **Details** on a vehicle's row to open its details page. An ECU
microchip and circuit traces illustrate the vehicle control unit. On wider
screens the diagram sits beside the hardware and software manifests, which are
stacked vertically; on smaller screens the diagram and manifest cards
rearrange for available width. Hardware includes the ECU ID, SGW serial number,
and HW part number;
software includes the SGW SCOMO ID, unified SW part number, and raw proxi
model year. Long values wrap without being shortened.
Switch between **Decoded text** (ANSI) and **Hex bytes** without duplicating rows.
`*`/space padding is retained and control bytes in decoded text appear as
`\xNN`. The proxi field is not guessed or converted to a calendar year.

The page reads `GET /registered_tbm/{vin}` from the configured server. Inventory
is persisted by the updated v3 server after device authentication (and approval
for a new VIN), so it remains visible offline. The page refreshes every 30
seconds while visible, or immediately with **Refresh details**. A refresh
failure keeps the last successful data and marks the connection as last known.
Older/manual vehicle registrations show
an explicit no-inventory state until a manifest-enabled TBM connects.
Deploy the updated server and TBM along with this dashboard; an old server or
failed request is reported explicitly rather than displayed as empty inventory.

## Package Repository

Use **Packages** to browse the configured repository. Expand a folder to see
its files, sizes, and which required binaries are missing or empty. Select
**Download** on a folder to save its files as a `.zip`. To add
a folder, select it with the folder picker; the three nonempty files must be
at the top level and each at most 25 MiB. Select **Publish package**. An
existing folder will not be overwritten. Publishing requires the updated server
with a `GITHUB_TOKEN` that has Contents read/write access to the package
repository; the token stays on the server. Publishing is separate from campaign
creation and does not copy files to a TBM.

## Campaign Dispatch

The package dropdown loads root-level folders from
`https://github.com/NAG-S-RAJ/Packages` through the server's `GET /packages` API.
GitHub access remains server-side. The package picker only reads folder names;
the Create Campaign page does not upload binaries.
Files are excluded; Git-tracked placeholder files allow otherwise empty package
folders to appear. Loading, empty, and error states are shown explicitly, with
a refresh button. Creation sends one `package_name` and `target_ecu`, without
uploading binaries or sending software versions.

Provision `vsp.bin`, `dp.bin`, and `sig.bin` in
`FOTA_DEMO/TBM_SW/Packages/<package_name>/` beside `TBM_SW_v2.0`. TBM pushes campaign JSON
and these three files to SGW over four separate TCP connections. Acknowledgement
is nonterminal: details/results show **Installed (SGW Confirmed)** only after an
SGW `installed` report with ERC 0. Failed/nonzero-ERC reports use the normal
failure flow without unsafe retransmission after SGW contact. Details show
transfer stage, verified files, retryability, recovery instructions, status, ERC (including zero),
and raw report; accepted reports remain in history. Historical receipt-only
campaigns are labelled **Package Received (Legacy Receipt)**, not installed.
No vehicle-version update is inferred, and no start-install command is sent.

Execute queues a campaign as **Waiting for Matching VIN Ping**, even if
the VIN is already connected. TBM sends only type and VIN every 30 seconds;
manifest inventory is retained from registration. The server matches only the authenticated
VIN, heartbeat VIN, and campaign VIN before sending. Other inventory parameters
remain available in vehicle details but are not compared or required for dispatch.
No reconnect or new SGW file transfer is required. Scheduled campaigns and
retries also wait for a matching VIN ping; active deployment timers begin
only when the package is dispatched.

## Live SGW Traffic

The SGW traffic page polls the existing server `/logs` endpoint and displays
only `[SGW][TRAFFIC]` entries. These are decoded summaries forwarded by an
approved, connected TBM; the same entries remain in the Overview page's Live
activity. The table does not show VINs. Its row numbers are positions in the
currently available log, not original capture frame numbers.

The Overview page's Clear logs action clears the shared server activity log,
including SGW traffic, for all dashboard users. The SGW page updates on its
next poll; newly received entries continue to appear. Saved capture files are
not deleted.

The server log is bounded and may report omitted traffic, so this page is not a
complete packet capture. It does not expose raw frame bytes or decrypt TLS.
Use the TBM's saved capture in Wireshark for full packet inspection. The page
shows an unavailable or access-denied state when `/logs` cannot be read.

Campaign lists can show browser-stored pending campaigns when the server is
unavailable; server-backed status requires a reachable server. GitHub package
listing also requires a reachable repository and appropriate token access for
private repositories.