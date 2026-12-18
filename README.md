# FOTA Dashboard v2

The dashboard is a static HTML, CSS and JavaScript client for the v2 FOTA
server. It has no frontend build step or package installation.

## Run

Open `login.html` in a browser, or serve this directory as static files:

```sh
python3 -m http.server 5500
```

Open `http://localhost:5500/login.html`. The demo login in `login.html` uses
`admin` / `admin` and browser session storage; it is not production security.
Do not expose this demo login as a production authentication mechanism.

The page scripts currently use `https://fota-server-v2-0.onrender.com` as the
server URL. To use a different backend, update the URL in the individual page
scripts under `static/js/`, including `sgw_traffic.js`. The browser must be able
to reach the backend and its CORS policy must allow the dashboard origin.
The v2 server setup and environment requirements are in
`../../FOTA_Server/FOTA_Server_v2.0/README.md`.

## Pages

| Page | Current features |
| --- | --- |
| Overview (`index.html`) | Connected and pending vehicles, campaign counts and distribution, approval actions, live activity and log download. |
| Vehicles (`registered_tbms.html`) | Register vehicles, view connected status and versions, search and manage registered vehicles. |
| Create campaign (`createCampaign.html`) | Select vehicle, firmware and target versions; configure immediate or scheduled initiation and retry limits, with a live deployment preview and setup progress. |
| Campaigns (`CampaignHistory.html`) | Filter and inspect campaign status, execute or stop eligible campaigns, and open details. |
| Campaign details (`campaign_details.html`) | Status, target firmware, timing, retries, history and available campaign actions. |
| Firmware repository (`firmware_repository.html`) | Upload firmware and inspect latest releases and history from the configured repository. |
| SGW traffic (`sgw_traffic.html`) | Live SGW packet-summary table with protocol and text filters, selectable decoded details and automatic scrolling when at the bottom. |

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
unavailable; server-backed status requires a reachable server. GitHub firmware
repository functions also require the corresponding server configuration.