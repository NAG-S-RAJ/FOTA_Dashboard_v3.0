const SERVER = "https://fota-server-v2-0.onrender.com";

const dashboardHealth = { pending: null, vehicles: null, campaigns: null, logs: null, database: null };
const pendingVehicleActions = new Map();
const DASHBOARD_REFRESH_MS = 15000;
const DASHBOARD_MAX_BACKOFF_MS = 120000;
let dashboardRefreshTimer;
let dashboardRefreshFailures = 0;
let dashboardRefreshInProgress = false;
const dashboardDate = document.getElementById("dashboardDate");
dashboardDate.dateTime = new Date().toISOString();
dashboardDate.textContent = new Date().toLocaleDateString(undefined, {
    day: "2-digit", month: "short", year: "numeric"
});

function escapeDashboardText(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
}

function updateDashboardHealth(source, available) {
    dashboardHealth[source] = available;
    const values = Object.values(dashboardHealth);
    const state = values.every(value => value === true) ? "online" :
        values.every(value => value === false) ? "offline" :
        values.some(value => value === false) ? "degraded" : "checking";
    const labels = { online: "Connected", offline: "Offline", degraded: "Degraded", checking: "Connecting" };
    document.getElementById("systemConnection").dataset.state = state;
    const status = document.getElementById("systemStatus");
    if (status.textContent !== labels[state]) status.textContent = labels[state];
    if (available) {
        document.getElementById("dashboardRefreshed").textContent = "Updated " +
            new Date().toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    }
}

async function dashboardRequest(path) {
    const response = await fetch(SERVER + path, { cache: "no-store", signal: AbortSignal.timeout(10000) });
    if (!response.ok) throw new Error("Server request failed");
    return response.json();
}

function downloadLogs(){

    window.location =
        SERVER + "/download_logs";
}

/* ==========================
   PENDING TBMS
========================== */

async function loadPending(){
    const list = document.getElementById("pendingList");
    try {
        const data = await dashboardRequest("/pending");
        document.getElementById("pendingCount").textContent = data.pending.length;
        list.innerHTML = data.pending.length ? data.pending.map(vin => {
            const action = pendingVehicleActions.get(vin);
            const escaped = escapeDashboardText(vin);
            return `<div class="pendingItem">
                <div class="pendingInfo"><b>${escaped}</b><span>Awaiting approval</span></div>
                <div class="buttonGroup">
                    <button class="approve" data-vin="${escaped}" data-approval-action="approve" ${action ? "disabled" : ""}>${action === "approve" ? "Approving..." : "Approve"}</button>
                    <button class="reject" data-vin="${escaped}" data-approval-action="reject" ${action ? "disabled" : ""}>${action === "reject" ? "Rejecting..." : "Reject"}</button>
                </div>
            </div>`;
        }).join("") : '<p class="dashboardEmpty">No pending approvals</p>';
        updateDashboardHealth("pending", true);
        return true;
    } catch (error) {
        document.getElementById("pendingCount").textContent = "-";
        list.innerHTML = '<p class="dashboardEmpty dashboardUnavailable">Pending requests unavailable</p>';
        updateDashboardHealth("pending", false);
        return false;
    }
}


/* ==========================
   CONNECTED TBMS
========================== */

async function loadTBMs(){
    const list = document.getElementById("tbmList");
    try {
        const data = await dashboardRequest("/tbms");
        document.getElementById("onlineCount").textContent = data.online_tbms.length;
        list.innerHTML = data.online_tbms.length ? data.online_tbms.map(vin => `
            <div class="onlineItem"><span class="dashboardVehicleVin">${escapeDashboardText(vin)}</span>
                <span class="dashboardVehicleState">Connected</span></div>
        `).join("") : '<p class="dashboardEmpty">No connected vehicles</p>';
        updateDashboardHealth("vehicles", true);
        return true;
    } catch (error) {
        document.getElementById("onlineCount").textContent = "-";
        list.innerHTML = '<p class="dashboardEmpty dashboardUnavailable">Connected vehicles unavailable</p>';
        updateDashboardHealth("vehicles", false);
        return false;
    }
}


async function changeVehicleApproval(vin, action) {
    if (pendingVehicleActions.has(vin)) return;
    pendingVehicleActions.set(vin, action);
    document.querySelectorAll("[data-vin]").forEach(button => {
        if (button.dataset.vin === vin) button.disabled = true;
    });
    try {
        const response = await fetch(SERVER + "/" + action + "/" + encodeURIComponent(vin), {
            method: "POST", signal: AbortSignal.timeout(10000)
        });
        const result = await response.json();
        if (!response.ok || result.status !== (action === "approve" ? "approved" : "rejected")) {
            throw new Error(result.message || "The vehicle request is no longer available.");
        }
    } catch (error) {
        alert("Unable to " + action + " vehicle: " + error.message);
    } finally {
        pendingVehicleActions.delete(vin);
        await Promise.all([loadPending(), loadTBMs()]);
    }
}

document.getElementById("pendingList").addEventListener("click", event => {
    const button = event.target.closest("button[data-approval-action]");
    if (!button || button.disabled) return;
    changeVehicleApproval(button.dataset.vin, button.dataset.approvalAction);
});


/* ==========================
   CAMPAIGNS
========================== */

async function loadCampaigns(){
    try {
        const summary = await dashboardRequest("/campaigns/summary");
        document.getElementById("campaignCount").innerText = summary.total;
        document.getElementById("completedMetric").textContent = summary.status_counts.executed || 0;
        document.getElementById("campaignLoadStatus").textContent = "";
        renderCampaignChart(summary.status_counts);
        updateDashboardHealth("campaigns", true);
        return true;
    } catch (error) {
        document.getElementById("campaignLoadStatus").textContent = "Server unavailable. Showing browser campaigns only.";
        const campaigns = getPendingCampaigns();
        document.getElementById("campaignCount").innerText = campaigns.length;
        document.getElementById("completedMetric").textContent = "-";
        renderCampaignChart(campaigns);
        updateDashboardHealth("campaigns", false);
        return false;
    }
}

async function loadDatabaseHealth() {
    const indicator = document.getElementById("databaseConnection");
    const label = document.getElementById("databaseStatus");
    try {
        const health = await dashboardRequest("/health/ready");
        const available = health.checks?.database === "ready";
        indicator.dataset.state = available ? "online" : "offline";
        label.textContent = available ? "Database ready" : "Database unavailable";
        updateDashboardHealth("database", available);
        return available;
    } catch (error) {
        indicator.dataset.state = "offline";
        label.textContent = "Database unavailable";
        updateDashboardHealth("database", false);
        return false;
    }
}

/* ==========================
   LOGS
========================== */

let firstLoad = true;
let renderedLogs = "";
let renderedLogLines = [];
let logCursorGeneration = "";
let logCursor = 0;
let clearingLogs = false;
let logGeneration = 0;

async function clearLogs() {
    if (clearingLogs || !confirm("Clear live activity and SGW logs for everyone? Saved captures will not be deleted.")) return;
    const button = document.getElementById("clearLogsButton");
    clearingLogs = true;
    logGeneration++;
    button.disabled = true;
    try {
        const response = await fetch(SERVER + "/logs", { method: "DELETE", signal: AbortSignal.timeout(10000) });
        if (!response.ok) throw new Error("Server returned " + response.status);
        firstLoad = true;
        renderedLogs = "";
        renderedLogLines = [];
        logCursorGeneration = "";
        logCursor = 0;
    } catch (error) {
        alert("Unable to clear logs: " + error.message);
    } finally {
        clearingLogs = false;
        button.disabled = false;
        await loadLogs();
    }
}

function logLineClass(line) {
    if (/\bUDS NEGATIVE RESPONSE\b|\]\[[A-Z_]*(FAIL|ERROR|TIMEOUT|MISSING|INVALID|DENIED)[A-Z_]*\]/.test(line)) return "logError";
    if (line.includes("[SGW][")) return /\| (DoIP|UDS|SOME\/IP)/.test(line) ? "logSgwDiag" : "logSgw";
    if (/\[(RETRY|SCHEDULE)\]/.test(line)) return "logRetry";
    if (line.includes("[TBM][LOG]")) return "logTbm";
    if (/\[(DEVICE|DISPATCH|EXECUTE)\]/.test(line)) return "logDevice";
    return "";
}

async function loadLogs() {
    if (clearingLogs) return true;
    const generation = logGeneration;
    const logs = document.getElementById("logs");
    try {
        const query = new URLSearchParams({ generation: logCursorGeneration, after: String(logCursor) });
        const data = await dashboardRequest("/logs/updates?" + query);
        if (generation !== logGeneration) return;
        const shouldScroll = firstLoad || logs.scrollTop + logs.clientHeight >= logs.scrollHeight - 20;
        if (data.reset || data.generation !== logCursorGeneration) {
            renderedLogLines = data.entries.map(entry => entry.message);
        } else {
            renderedLogLines.push(...data.entries.map(entry => entry.message));
        }
        renderedLogLines = renderedLogLines.slice(-2000);
        logCursorGeneration = data.generation;
        logCursor = data.cursor;
        const text = renderedLogLines.join("\n");
        if (text !== renderedLogs || firstLoad) {
            logs.innerHTML = renderedLogLines.length ? renderedLogLines.map(line =>
                `<span class="logLine ${logLineClass(line)}">${escapeDashboardText(line)}</span>`).join("\n") :
                "No activity recorded.";
            renderedLogs = text;
        }
        if (shouldScroll) logs.scrollTop = logs.scrollHeight;
        firstLoad = false;
        document.getElementById("activityStatus").textContent = "Live";
        updateDashboardHealth("logs", true);
        return true;
    } catch (error) {
        if (generation !== logGeneration) return;
        document.getElementById("activityStatus").textContent = "Unavailable";
        if (firstLoad) logs.textContent = "Activity log unavailable.";
        updateDashboardHealth("logs", false);
        return false;
    }
}

function scheduleDashboardRefresh(delay) {
    clearTimeout(dashboardRefreshTimer);
    if (document.visibilityState !== "visible") return;
    dashboardRefreshTimer = setTimeout(refreshDashboard, delay);
}

async function refreshDashboard() {
    if (document.visibilityState !== "visible" || dashboardRefreshInProgress) return;
    dashboardRefreshInProgress = true;
    const results = await Promise.all([
        loadPending(), loadTBMs(), loadLogs(), loadCampaigns(), loadDatabaseHealth()
    ]);
    dashboardRefreshInProgress = false;
    dashboardRefreshFailures = results.every(Boolean) ? 0 : Math.min(dashboardRefreshFailures + 1, 4);
    const delay = Math.min(
        DASHBOARD_REFRESH_MS * (2 ** Math.max(0, dashboardRefreshFailures - 1)),
        DASHBOARD_MAX_BACKOFF_MS
    );
    scheduleDashboardRefresh(delay);
}

document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
        clearTimeout(dashboardRefreshTimer);
        return;
    }
    refreshDashboard();
});

refreshDashboard();
