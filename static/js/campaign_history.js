const SERVER = "https://fota-server-v3-0.onrender.com";

let serverCampaignIds = new Set();
let campaignRecords = new Map();
const CAMPAIGN_PAGE_SIZE = 10;
const CAMPAIGN_REFRESH_MS = 15000;
const CAMPAIGN_MAX_BACKOFF_MS = 120000;
let campaignPageOffset = 0;
let campaignFilterKey = "";
let campaignRefreshTimer;
let campaignRefreshFailures = 0;
let campaignRefreshInProgress = false;

function campaignCreationTime(campaign) {
    const createdAt = Date.parse(campaign.created_at || campaign.createdAt || "");
    if (Number.isFinite(createdAt)) {
        return createdAt;
    }

    const generatedDate = String(campaign.campaign_id).match(/_(\d{4})(\d{2})(\d{2})_(\d{2})(\d{2})$/);
    if (generatedDate) {
        const [, year, month, day, hour, minute] = generatedDate;
        return new Date(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute)).getTime();
    }

    return 0;
}

function campaignCreatedLabel(campaign) {
    const timestamp = campaignCreationTime(campaign);
    if (!timestamp) return '<span class="campaignMuted">Unavailable</span>';
    const created = new Date(timestamp);
    const date = created.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" });
    const time = created.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZoneName: "short" });
    return `<time datetime="${created.toISOString()}">
        <span>${escapeCampaignText(date)}</span><small>${escapeCampaignText(time)}</small>
    </time>`;
}

function escapeCampaignText(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);
}

function campaignMatchesFilters(campaign, filters) {
    const state = campaignState(campaign.status);
    const createdAt = campaignCreationTime(campaign);
    const cutoff = filters.days ? Date.now() - filters.days * 24 * 60 * 60 * 1000 : 0;
    return (!filters.search || [campaign.campaign_id, campaign.vin, campaign.campaign_name]
        .some(value => String(value || "").toLowerCase().includes(filters.search))) &&
        (!filters.vin || String(campaign.vin || "").toLowerCase().includes(filters.vin)) &&
        (!filters.status || (filters.status === "active" ? ["created", "running"].includes(state) : state === filters.status)) &&
        (!cutoff || (createdAt > 0 && createdAt >= cutoff));
}

function countCampaignStates(campaigns) {
    const counts = Object.fromEntries(CAMPAIGN_STATES.map(state => [state.key, 0]));
    campaigns.forEach(campaign => counts[campaignState(campaign.status)]++);
    return counts;
}

async function loadCampaigns() {
    const campaignList = document.getElementById("campaignList");
    const filters = {
        search: document.getElementById("searchCampaign").value.trim().toLowerCase(),
        status: document.getElementById("campaignStatusFilter").value,
        vin: document.getElementById("campaignVehicleFilter").value.trim().toLowerCase(),
        days: Number(document.getElementById("campaignDateFilter").value)
    };
    const filterKey = JSON.stringify(filters);
    if (filterKey !== campaignFilterKey) {
        campaignPageOffset = 0;
        campaignFilterKey = filterKey;
    }

    try {
        const parameters = new URLSearchParams({
            limit: String(CAMPAIGN_PAGE_SIZE),
            offset: String(campaignPageOffset),
            status: filters.status,
            vin: filters.vin,
            search: filters.search,
            days: String(filters.days)
        });
        const response = await fetch(SERVER + "/campaigns/page?" + parameters, { cache: "no-store" });
        if (!response.ok) throw new Error("Unable to load server campaigns");

        const page = await response.json();
        let campaigns = page.items;
        let total = page.total;
        let statusCounts = page.status_counts;
        serverCampaignIds = new Set(campaigns.map(campaign => campaign.campaign_id));
        document.getElementById("campaignLoadStatus").textContent = "";
        campaignRecords = new Map(campaigns.map(campaign => [campaign.campaign_id, campaign]));

        if (!campaigns.length && campaignPageOffset > 0 && campaignPageOffset >= total) {
            campaignPageOffset = Math.max(0, Math.ceil(total / CAMPAIGN_PAGE_SIZE) - 1) * CAMPAIGN_PAGE_SIZE;
            return loadCampaigns();
        }

        document.getElementById("campaignCount").textContent = total;
        document.getElementById("runningCount").textContent = statusCounts.running || 0;
        document.getElementById("completedCount").textContent = statusCounts.executed || 0;
        renderCampaignChart(statusCounts);

        const firstItem = total ? campaignPageOffset + 1 : 0;
        const lastItem = campaignPageOffset + campaigns.length;
        document.getElementById("campaignVisibleCount").textContent =
            `Showing ${firstItem}-${lastItem} of ${total} campaigns`;
        document.getElementById("campaignPagination").hidden = total <= CAMPAIGN_PAGE_SIZE;
        document.getElementById("previousCampaignPage").disabled = campaignPageOffset === 0;
        document.getElementById("nextCampaignPage").disabled = !page.has_more;

        campaignList.innerHTML = "";
        if (!campaigns.length) {
            campaignList.textContent = total ? "No campaigns on this page" : "No campaigns match these filters";
            return true;
        }

        const rows = campaigns.map(c => {
            const state = campaignState(c.status);
            const progressMatch = String(c.status).match(/downloading\s+(\d+(?:\.\d+)?)%/i);
            const progress = state === "executed" ? 100 : progressMatch ?
                Math.min(100, Math.max(0, Number(progressMatch[1]))) : 0;
            const createdLabel = campaignCreatedLabel(c);
            const stateLabel = c.package_name && c.status === "completed" ? "Package received" :
                CAMPAIGN_STATES.find(item => item.key === state).label;
            const errorCode = escapeCampaignText(c.error_code || (state === "failed" ? ({
                checksum_failed: "CHECKSUM_FAILED",
                send_failed: "SEND_FAILED",
                transfer_failed: "TRANSFER_FAILED"
            }[String(c.status).trim().toLowerCase()] || "CAMPAIGN_FAILED") : ""));
            const isWaitingRetry = String(c.status).trim().toLowerCase() === "waiting_retry";
            const isWaitingVehicle = ["waiting_vehicle", "scheduled"].includes(String(c.status).trim().toLowerCase());
            const waitingLabel = String(c.status).trim().toLowerCase() === "scheduled" ?
                "Scheduled for " + new Date(c.scheduled_at * 1000).toLocaleString() :
                "Waiting for matching VIN ping";
            const retryLabel = Number(c.max_retries) > 0 ? `Retry ${Number(c.retry_count) || 0} of ${Number(c.max_retries)}` : "";
            const detailsHref = serverCampaignIds.has(c.campaign_id) ?
                "campaign_details.html?id=" + encodeURIComponent(c.campaign_id) : "";
            c = Object.fromEntries(Object.entries(c).map(([key, value]) => [key, escapeCampaignText(value)]));

            return `
                <tr class="campaignRow" data-campaign-id="${c.campaign_id}">
                    <td data-label="Campaign" class="campaignIdentity">
                        <h3>${detailsHref ? `<a class="campaignDetailsLink" href="${detailsHref}">${c.campaign_name || "Untitled campaign"}</a>` : c.campaign_name || "Untitled campaign"}</h3>
                        <span class="campaignIdentifier">${c.campaign_id}</span>
                    </td>
                    <td data-label="Vehicle"><span class="campaignVin">${c.vin}</span></td>
                    <td data-label="Package / Firmware" class="campaignFirmware">${c.package_name ? `
                        <span>${c.package_name}</span><small>${c.target_ecu} - receipt only</small>` : `
                        <span>${c.target_ecu !== "SPAAK" && c.sgw_target_version ? `SGW ${c.sgw_target_version}` : "-"}</span>
                        <small>${c.target_ecu !== "SGW" && c.spaak_target_version ? `SPAAK ${c.spaak_target_version}` : "-"}</small>`}
                    </td>
                    <td data-label="Created" class="campaignCreated">${createdLabel}</td>
                    <td data-label="Deployment" class="campaignDeployment">
                        <span class="statusBadge status-${state}" title="${c.status}">${stateLabel}</span>
                        <div class="campaignProgressLine">
                            <div class="progressBar" role="progressbar" aria-label="Deployment progress"
                                aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress}">
                                <div class="progressFill ${state}" style="width:${progress}%"></div>
                            </div>
                            <span>${progress}%</span>
                        </div>
                        ${errorCode ? `<div class="campaignFailure"><code>${errorCode}</code></div>` : ""}
                        ${isWaitingVehicle ? `<div class="campaignFailure"><span>${escapeCampaignText(waitingLabel)}</span></div>` : ""}
                        ${isWaitingRetry || retryLabel ? `<div class="campaignFailure">
                            ${isWaitingRetry ? `<code>${c.error_code || "FAILED"}</code><span>Failed - Waiting for Retry</span>` : ""}
                            ${retryLabel ? `<span>${retryLabel}</span>` : ""}
                        </div>` : ""}
                    </td>
                    <td data-label="Actions" class="campaignActionCell">
                        <div class="campaignActions">
                            ${detailsHref ? `<a class="secondary detailsBtn" href="${detailsHref}">Details</a>` :
                                `<button class="deleteBtn" data-delete-id="${c.campaign_id}">Delete</button>`}
                        </div>
                    </td>
                </tr>`;
        }).join("");

        campaignList.innerHTML = `
            <table class="campaignTable">
                <caption class="visuallyHidden">Campaigns ordered by creation time, newest first</caption>
                <thead><tr><th scope="col">Campaign</th><th scope="col">Vehicle</th>
                    <th scope="col">Package / Firmware</th><th scope="col" aria-sort="descending">Created</th>
                    <th scope="col">Deployment</th><th scope="col">Actions</th></tr></thead>
                <tbody>${rows}</tbody>
            </table>`;
        return true;
    } catch (error) {
        console.error(error);
        const localCampaigns = getPendingCampaigns().filter(campaign => campaignMatchesFilters(campaign, filters));
        if (localCampaigns.length) {
            const statusCounts = countCampaignStates(localCampaigns);
            const campaigns = localCampaigns.slice(campaignPageOffset, campaignPageOffset + CAMPAIGN_PAGE_SIZE);
            const total = localCampaigns.length;
            serverCampaignIds = new Set();
            campaignRecords = new Map(campaigns.map(campaign => [campaign.campaign_id, campaign]));
            document.getElementById("campaignLoadStatus").textContent = "Server unavailable. Showing browser campaigns only.";
            document.getElementById("campaignCount").textContent = total;
            document.getElementById("runningCount").textContent = statusCounts.running || 0;
            document.getElementById("completedCount").textContent = statusCounts.executed || 0;
            renderCampaignChart(statusCounts);
            document.getElementById("campaignPagination").hidden = total <= CAMPAIGN_PAGE_SIZE;
            document.getElementById("previousCampaignPage").disabled = campaignPageOffset === 0;
            document.getElementById("nextCampaignPage").disabled = campaignPageOffset + campaigns.length >= total;
            document.getElementById("campaignVisibleCount").textContent =
                `Showing ${total ? campaignPageOffset + 1 : 0}-${campaignPageOffset + campaigns.length} of ${total} campaigns`;
            campaignList.innerHTML = campaigns.length ? `
                <table class="campaignTable">
                    <thead><tr><th scope="col">Campaign</th><th scope="col">Vehicle</th>
                        <th scope="col">Created</th><th scope="col">Deployment</th><th scope="col">Actions</th></tr></thead>
                    <tbody>${campaigns.map(campaign => {
                        const state = campaignState(campaign.status);
                        const stateLabel = CAMPAIGN_STATES.find(item => item.key === state).label;
                        return `<tr class="campaignRow" data-campaign-id="${escapeCampaignText(campaign.campaign_id)}">
                            <td data-label="Campaign"><strong>${escapeCampaignText(campaign.campaign_name || "Untitled campaign")}</strong>
                                <span class="campaignIdentifier">${escapeCampaignText(campaign.campaign_id)}</span></td>
                            <td data-label="Vehicle">${escapeCampaignText(campaign.vin)}</td>
                            <td data-label="Created">${campaignCreatedLabel(campaign)}</td>
                            <td data-label="Deployment"><span class="statusBadge status-${state}">${stateLabel}</span></td>
                            <td data-label="Actions"><button class="deleteBtn" data-delete-id="${escapeCampaignText(campaign.campaign_id)}">Delete</button></td>
                        </tr>`;
                    }).join("")}</tbody>
                </table>` : "No browser campaigns match these filters.";
            return false;
        }
        document.getElementById("campaignLoadStatus").textContent = "Unable to load campaigns. Refresh to retry.";
        campaignList.textContent = "Campaigns are unavailable.";
        return false;
    }
}

async function deleteCampaign(id) {

    if (
        !confirm(
            "Delete Campaign " +
            id +
            " ?"
        )
    ) {
        return;
    }

    try {

        const pendingCampaigns = getPendingCampaigns();
        if (!serverCampaignIds.has(id) && pendingCampaigns.some(campaign => campaign.campaign_id === id)) {
            savePendingCampaigns(pendingCampaigns.filter(campaign => campaign.campaign_id !== id));
            await loadCampaigns();
            return;
        }

        const response =
            await fetch(

                SERVER +
                "/campaign/" +
                id,

                {
                    method: "DELETE"
                }

            );

        const result =
            await response.json();

        if (
            result.status ==
            "deleted"
        ) {

            savePendingCampaigns(getPendingCampaigns().filter(campaign => campaign.campaign_id !== id));
            loadCampaigns();

        }
        else {

            alert(
                "Delete failed"
            );

        }

    }
    catch (e) {

        alert(e);

    }

}

document.getElementById("previousCampaignPage").addEventListener("click", () => {
    campaignPageOffset = Math.max(0, campaignPageOffset - CAMPAIGN_PAGE_SIZE);
    loadCampaigns();
});

document.getElementById("nextCampaignPage").addEventListener("click", () => {
    campaignPageOffset += CAMPAIGN_PAGE_SIZE;
    loadCampaigns();
});

document.getElementById("campaignList").addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button || button.disabled) {
        return;
    }
    if (button.dataset.deleteId !== undefined) {
        deleteCampaign(button.dataset.deleteId);
    }
});

let campaignSearchTimer;
document.getElementById("searchCampaign").addEventListener("input", () => {
    clearTimeout(campaignSearchTimer);
    campaignSearchTimer = setTimeout(loadCampaigns, 250);
});

[
    "campaignStatusFilter",
    "campaignVehicleFilter",
    "campaignDateFilter"
].forEach(id => document.getElementById(id).addEventListener("change", loadCampaigns));

function scheduleCampaignRefresh(delay) {
    clearTimeout(campaignRefreshTimer);
    if (document.visibilityState !== "visible") return;
    campaignRefreshTimer = setTimeout(refreshCampaignHistory, delay);
}

async function refreshCampaignHistory() {
    if (document.visibilityState !== "visible" || campaignRefreshInProgress) return;
    campaignRefreshInProgress = true;
    const available = await loadCampaigns(true);
    campaignRefreshInProgress = false;
    campaignRefreshFailures = available ? 0 : Math.min(campaignRefreshFailures + 1, 4);
    scheduleCampaignRefresh(Math.min(
        CAMPAIGN_REFRESH_MS * (2 ** Math.max(0, campaignRefreshFailures - 1)),
        CAMPAIGN_MAX_BACKOFF_MS
    ));
}

document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
        clearTimeout(campaignRefreshTimer);
        return;
    }
    refreshCampaignHistory();
});

refreshCampaignHistory();
