const SERVER = "https://fota-server-v3-0.onrender.com";
const campaignId = new URLSearchParams(location.search).get("id") || "";
let currentCampaign = null;
let campaignActionInProgress = false;

const CATEGORY_LABELS = {
    created: "PENDING", running: "RUNNING", executed: "SUCCESS",
    failed: "FAILED", stopped: "STOPPED", closed: "CLOSED", other: "UNKNOWN"
};

const SUB_STATUS_LABELS = {
    pending: "Waiting for execution",
    created: "Waiting for execution",
    sent: "Campaign Sent",
    acknowledged: "Acknowledged by Vehicle",
    running: "Deployment In Progress",
    executing: "Deployment In Progress",
    in_progress: "Deployment In Progress",
    waiting_retry: "Failed - Waiting for Retry",
    waiting_vehicle: "Waiting for Matching VIN Ping",
    completed: "Completed",
    failed: "Failed",
    checksum_failed: "Checksum Failed",
    send_failed: "Send Failed",
    stopped: "Stopped by Operator"
};

function toDate(value) {
    if (value === null || value === undefined || value === "") return null;
    const date = typeof value === "number" ? new Date(value * 1000) : new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
}

function formatTime(value, fallback = "-") {
    const date = toDate(value);
    return date ? date.toLocaleString(undefined, {
        year: "numeric", month: "short", day: "2-digit",
        hour: "2-digit", minute: "2-digit", second: "2-digit"
    }) : fallback;
}

function subStatus(status, campaign) {
    const value = String(status || "").trim().toLowerCase();
    if (value === "completed" && campaign?.package_name) return "Package Received (No Installation)";
    if (value.startsWith("downloading")) return status;
    if (value === "scheduled" && campaign) {
        return "Scheduled for " + formatTime(campaign.scheduled_at) + " (executes automatically)";
    }
    return SUB_STATUS_LABELS[value] || status || "-";
}

const INITIATION_LABELS = { immediate: "Immediate", scheduled: "Scheduled" };

function campaignProgress(campaign, state) {
    if (state === "executed") return 100;
    const match = String(campaign.status).match(/downloading\s+(\d+(?:\.\d+)?)%/i);
    return match ? Math.min(100, Math.max(0, Number(match[1]))) : 0;
}

function categoryBadge(category) {
    const key = String(category || "").toLowerCase();
    return `<span class="detailBadge badge-${escapePlatformText(key)}">${escapePlatformText(category || "-")}</span>`;
}

function definitionRows(rows) {
    return `<dl class="detailTable">${rows.map(([label, value]) =>
        `<dt>${escapePlatformText(label)}</dt><dd>${escapePlatformText(value ?? "-")}</dd>`).join("")}</dl>`;
}

function renderSummary(campaign, state) {
    const category = campaign.status === "waiting_vehicle" ? "PENDING" : CATEGORY_LABELS[state];
    document.title = `Campaign ${campaign.campaign_id}`;
    document.getElementById("breadcrumbCurrent").textContent = campaign.campaign_id;
    document.getElementById("detailTitle").textContent = campaign.campaign_name || campaign.campaign_id;

    const pill = document.getElementById("detailStatusPill");
    pill.textContent = category;
    pill.className = "detailPill pill-" + category.toLowerCase();
    document.getElementById("detailSubStatus").textContent = subStatus(campaign.status, campaign);

    const isTerminal = ["executed", "failed", "stopped", "closed"].includes(state);
    const endTime = campaign.completed_at || campaign.failed_at || campaign.stopped_at ||
        (isTerminal ? campaign.history[0]?.created_at : null);
    document.getElementById("timelineCreated").textContent = formatTime(campaign.created_at);
    document.getElementById("timelineStart").textContent = formatTime(campaign.execution_started_at, "Not started");
    document.getElementById("timelineUpdated").textContent = formatTime(campaign.history[0]?.created_at);
    document.getElementById("timelineEnd").textContent = formatTime(endTime, "Not yet completed");

    const progress = campaignProgress(campaign, state);
    const fill = document.getElementById("detailProgressFill");
    fill.style.width = progress + "%";
    fill.className = "detailProgressFill fill-" + category.toLowerCase();
    fill.parentElement.setAttribute("aria-valuenow", progress);
    document.getElementById("detailProgressLabel").textContent = progress + "%";

    document.getElementById("detailVin").textContent = campaign.vin || "-";
    const versions = [
        campaign.target_ecu !== "SPAAK" && campaign.sgw_target_version ? `SGW to ${campaign.sgw_target_version}` : "",
        campaign.target_ecu !== "SGW" && campaign.spaak_target_version ? `SPAAK to ${campaign.spaak_target_version}` : ""
    ].filter(Boolean).join(", ");
    document.getElementById("detailAction").textContent =
        campaign.package_name ? `Send package ${campaign.package_name} (receipt only)` :
            "Update Selected Software to Specific Versions" + (versions ? ` (${versions})` : "");
    const connection = document.getElementById("detailConnection");
    connection.textContent = campaign.vehicle_connected ? "Connected" : "Offline";
    connection.className = campaign.vehicle_connected ? "connectionOnline" : "connectionOffline";

    const maxRetries = Number(campaign.max_retries) || 0;
    const retryCount = Number(campaign.retry_count) || 0;
    document.getElementById("retryCurrentLabel").textContent = maxRetries ? `Retry ${retryCount}` : "Retry disabled";
    document.getElementById("retryMaxLabel").textContent = maxRetries ? `${maxRetries} ${maxRetries === 1 ? "Retry" : "Retries"}` : "";
    document.getElementById("retryBar").innerHTML = Array.from({ length: Math.max(maxRetries, 1) }, (_, index) =>
        `<span class="${maxRetries && index < retryCount ? "used" : ""}"></span>`).join("");

    const isScheduled = String(campaign.status).toLowerCase() === "scheduled";
    const canExecute = state === "created" && !isScheduled;
    const canStop = state === "running" || isScheduled;
    const executeButton = document.getElementById("executeButton");
    const stopButton = document.getElementById("stopButton");
    executeButton.hidden = !canExecute;
    executeButton.disabled = campaignActionInProgress;
    stopButton.disabled = !canStop || campaignActionInProgress;
    stopButton.title = isScheduled ? "Cancel the scheduled execution" : canExecute ?
        "Execute the campaign before stopping" : canStop ? "Stop this campaign" : "Campaign is not running";
    document.getElementById("deleteButton").disabled = campaignActionInProgress;
}

function renderDetails(campaign) {
    const maxRetries = Number(campaign.max_retries) || 0;
    document.getElementById("panel-details").innerHTML = `
        <h3>General</h3>
        ${definitionRows([
            ["Campaign ID", campaign.campaign_id],
            ["Campaign Name", campaign.campaign_name],
            ["VIN", campaign.vin],
            ["Status", subStatus(campaign.status, campaign)],
            ["Creation Time", formatTime(campaign.created_at)],
            ["Execution Start", formatTime(campaign.execution_started_at, "Not started")],
            ["Completion Date", formatTime(campaign.completed_at, "Not yet completed")],
            ["Target ECU", campaign.target_ecu],
            ["Server Initiated", INITIATION_LABELS[campaign.initiation] || campaign.initiation],
            ["Scheduled Start", campaign.initiation === "scheduled" ? formatTime(campaign.scheduled_at) : "-"],
            ["Retry", maxRetries ? `Limited (${maxRetries})` : "None"],
            ["Retries Used", maxRetries ? `${campaign.retry_count || 0} of ${maxRetries}` : "-"],
            ["Retry Trigger", "Authenticated ping with matching VIN"],
            ["Vehicle Connection", campaign.vehicle_connected ? "Connected" : "Offline"],
            ["Description", campaign.description || "-"]
        ])}
        <h3>Action</h3>
        ${definitionRows(campaign.package_name ? [
            ["Action", "Send package folder name (receipt only; no download or flashing)"],
            ["Package", campaign.package_name]
        ] : [
            ["Action", "Update selected software to specific versions"],
            ["SGW Target Version", campaign.sgw_target_version || "-"],
            ["SPAAK Target Version", campaign.spaak_target_version || "-"]
        ])}`;
}

function renderResults(campaign, state) {
    const packageCampaign = Boolean(campaign.package_name);
    const ecus = packageCampaign
        ? ["SGW", "SPAAK"].filter(ecu => campaign.target_ecu === ecu || campaign.target_ecu === "BOTH")
            .map(ecu => [ecu, "", campaign.package_name])
        : [
        ["SGW", campaign.sgw_target_version, campaign.sgw_firmware],
        ["SPAAK", campaign.spaak_target_version, campaign.spaak_firmware]
    ].filter(([ecu, , firmware]) => firmware && (campaign.target_ecu === ecu || campaign.target_ecu === "BOTH"));
    document.getElementById("panel-results").innerHTML = `
        <h3>Results</h3>
        <table class="detailResultTable">
            <thead><tr><th scope="col">ECU</th>${packageCampaign ? '<th scope="col">Package</th>' :
                '<th scope="col">Target Version</th><th scope="col">Firmware File</th>'}<th scope="col">Result</th></tr></thead>
            <tbody>${ecus.map(([ecu, version, firmware]) => `<tr>
                <td>${escapePlatformText(ecu)}</td>${packageCampaign ? "" : `<td>${escapePlatformText(version || "-")}</td>`}
                <td><code>${escapePlatformText(firmware)}</code></td><td>${packageCampaign
                    ? escapePlatformText(subStatus(campaign.status, campaign)) : categoryBadge(CATEGORY_LABELS[state])}</td></tr>`).join("") ||
                `<tr><td colspan="${packageCampaign ? 3 : 4}">No ${packageCampaign ? "package" : "firmware"} selected</td></tr>`}</tbody>
        </table>
        <h3>Last Error</h3>
        ${definitionRows([
            ["Error Code", campaign.error_code || "-"],
            ["Error Message", campaign.error_message || "-"],
            ["Failed At", formatTime(campaign.failed_at)]
        ])}`;
}

function renderBreakdown(campaign) {
    const history = campaign.history;
    const counts = {};
    history.forEach(event => counts[event.status] = (counts[event.status] || 0) + 1);
    const failures = history.filter(event => event.event_type.startsWith("Failed")).length;
    const retries = history.filter(event => /^Retry \d+ Triggered$/.test(event.event_type)).length;
    const categories = ["PENDING", "RUNNING", "SUCCESS", "FAILED", "STOPPED"];
    document.getElementById("panel-breakdown").innerHTML = `
        <h3>Operation Statuses</h3>
        <ul class="detailBreakdown">${categories.map(category => `
            <li>${categoryBadge(category)}<strong>${counts[category] || 0}</strong><span>status updates</span></li>`).join("")}
        </ul>
        <h3>Attempts</h3>
        ${definitionRows([
            ["Total Attempts", campaign.execution_started_at ? 1 + retries : 0],
            ["Failed Attempts", failures],
            ["Retries Triggered", retries],
            ["Retries Remaining", Math.max(0, (Number(campaign.max_retries) || 0) - (Number(campaign.retry_count) || 0))]
        ])}`;
}

function renderHistory(campaign) {
    document.getElementById("panel-history").innerHTML = `
        <h3>Status History</h3>
        ${campaign.history.length ? `<ol class="detailHistory">${campaign.history.map(event => `
            <li class="historyItem history-${escapePlatformText(String(event.status).toLowerCase())}">
                <div class="historyMain">
                    ${categoryBadge(event.status)}
                    <strong>${escapePlatformText(event.event_type)}</strong>
                </div>
                <div class="historyTime"><span>Creation Time Stamp:</span> ${escapePlatformText(formatTime(event.created_at))}</div>
                <div class="historyInfo"><span>Status Information:</span> ${escapePlatformText(event.detail || "")}</div>
            </li>`).join("")}</ol>` : '<p class="detailMuted">No status history recorded yet.</p>'}`;
}

async function loadCampaignDetails() {
    const status = document.getElementById("detailLoadStatus");
    if (!campaignId) {
        status.textContent = "No campaign selected.";
        return;
    }
    try {
        const response = await fetch(SERVER + "/campaign/" + encodeURIComponent(campaignId), { cache: "no-store" });
        const result = await response.json();
        if (!response.ok) throw new Error(campaignResponseMessage(result, "Unable to load campaign"));
        currentCampaign = result;
        const state = campaignState(result.status);
        renderSummary(result, state);
        renderDetails(result);
        renderResults(result, state);
        renderBreakdown(result);
        renderHistory(result);
        status.textContent = "";
    } catch (error) {
        console.error(error);
        status.textContent = "Unable to load campaign: " + error.message;
    }
}

async function runCampaignAction(action) {
    if (campaignActionInProgress || !currentCampaign) return;
    if (action === "stop" && !confirm(String(currentCampaign.status).toLowerCase() === "scheduled" ?
        "Cancel the scheduled execution of campaign " + campaignId + "?" :
        "Stop campaign " + campaignId + "? This cannot undo firmware already transferred or installed.")) return;
    campaignActionInProgress = true;
    document.querySelectorAll(".detailToolbar button").forEach(button => button.disabled = true);
    try {
        const response = await fetch(SERVER + "/campaign/" + encodeURIComponent(campaignId) + "/" + action, { method: "POST" });
        const result = await response.json();
        const expected = action === "stop" ? ["stopped"] : ["sent", "waiting_vehicle"];
        if (!response.ok || !expected.includes(result.status)) {
            throw new Error(campaignResponseMessage(result, action === "stop" ? "Stop failed" : "Execution failed"));
        }
        if (result.status === "waiting_vehicle") {
            alert(result.message || "The campaign will start when the vehicle pings.");
        } else if (action === "stop" && !result.device_notified && !result.already_stopped) {
            alert("Campaign stopped on the server. The vehicle could not be notified; an update already in progress may continue on the device.");
        }
    } catch (error) {
        alert(`Unable to ${action} campaign: ${error.message}`);
    } finally {
        campaignActionInProgress = false;
        await loadCampaignDetails();
    }
}

async function deleteCampaign() {
    if (campaignActionInProgress || !confirm("Delete campaign " + campaignId + "?")) return;
    campaignActionInProgress = true;
    document.querySelectorAll(".detailToolbar button").forEach(button => button.disabled = true);
    try {
        const response = await fetch(SERVER + "/campaign/" + encodeURIComponent(campaignId), { method: "DELETE" });
        const result = await response.json();
        if (!response.ok || result.status !== "deleted") {
            throw new Error(campaignResponseMessage(result, "Delete failed"));
        }
        window.location = "CampaignHistory.html";
    } catch (error) {
        alert("Unable to delete campaign: " + error.message);
        campaignActionInProgress = false;
        await loadCampaignDetails();
    }
}

function selectTab(tab) {
    document.querySelectorAll(".detailTabs [role=tab]").forEach(item => {
        const selected = item === tab;
        item.setAttribute("aria-selected", String(selected));
        item.tabIndex = selected ? 0 : -1;
        document.getElementById(item.getAttribute("aria-controls")).hidden = !selected;
    });
}

document.querySelector(".detailTabs").addEventListener("click", event => {
    const tab = event.target.closest("[role=tab]");
    if (tab) selectTab(tab);
});

document.querySelector(".detailTabs").addEventListener("keydown", event => {
    if (!["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    const tabs = [...document.querySelectorAll(".detailTabs [role=tab]")];
    const index = tabs.indexOf(document.activeElement);
    const next = tabs[(index + (event.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
    selectTab(next);
    next.focus();
});

document.getElementById("executeButton").addEventListener("click", () => runCampaignAction("execute"));
document.getElementById("stopButton").addEventListener("click", () => runCampaignAction("stop"));
document.getElementById("deleteButton").addEventListener("click", deleteCampaign);

loadCampaignDetails();
setInterval(loadCampaignDetails, 3000);
