if(
    sessionStorage.getItem(
        "fota_logged_in"
    ) !== "true"
){
    window.location = "login.html";
}

const PENDING_CAMPAIGNS_KEY = "fota_pending_campaigns";

function renderPlatformHeader() {
    const host = document.getElementById("platformHeader");
    if (!host) return;
    const currentPage = location.pathname.split("/").pop();
    const links = [
        ["index.html", "Overview"],
        ["registered_tbms.html", "Vehicles"],
        ["CampaignHistory.html", "Campaigns"],
        ["packages.html", "Packages"],
        ["sgw_traffic.html", "SGW Logs"]
    ];
    const isCreating = currentPage === "createCampaign.html";
    const inCampaigns = isCreating || currentPage === "campaign_details.html";
    const inVehicles = currentPage === "vehicle_details.html";
    host.outerHTML = `<header class="dashboardHeader">
        <div class="dashboardHeaderInner">
            <a class="dashboardBrand" href="index.html" aria-label="FOTA Platform 3.0 dashboard">
                <img src="static/images/logo.png" alt="Bosch" class="dashboardBrandImage">
                <span class="dashboardBrandDivider"></span>
                <span><strong>FOTA Platform 3.0</strong><small>Firmware operations</small></span>
            </a>
            <div class="dashboardUtilities">
                <a class="platformHeaderAction" href="${isCreating ? "CampaignHistory.html" : "createCampaign.html"}">${isCreating ? "View campaigns" : "Create campaign"}</a>
                <button class="dashboardLogout" onclick="logout()">Log out</button>
            </div>
        </div>
        <nav class="dashboardNav" aria-label="Main navigation">${links.map(([href, label]) =>
            `<a href="${href}"${currentPage === href || inCampaigns && href === "CampaignHistory.html" || inVehicles && href === "registered_tbms.html" ? ' aria-current="page"' : ""}>${label}</a>`
        ).join("")}</nav>
    </header>`;
}

renderPlatformHeader();

const currentNavLink = document.querySelector('.dashboardNav a[aria-current="page"]');
if (currentNavLink) {
    const navigation = currentNavLink.closest(".dashboardNav");
    if (navigation.scrollWidth > navigation.clientWidth) {
        currentNavLink.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
}

function escapePlatformText(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
}

function getPendingCampaigns() {
    const stored = JSON.parse(localStorage.getItem(PENDING_CAMPAIGNS_KEY) || "[]");
    const migrated = stored.map(campaign => {
        const result = Object.fromEntries(Object.entries(campaign).filter(([key]) => !key.endsWith("_version")));
        ["firmware"].forEach(field => {
            const previous = "bcm_" + field;
            const current = "spaak_" + field;
            if (previous in result) {
                if (!(current in result)) result[current] = result[previous];
                delete result[previous];
            }
        });
        if (typeof result.target_ecu === "string") result.target_ecu = result.target_ecu.replace(/\bBCM\b/g, "SPAAK");
        return result;
    });
    if (JSON.stringify(stored) !== JSON.stringify(migrated)) savePendingCampaigns(migrated);
    return migrated;
}

function savePendingCampaigns(campaigns) {
    localStorage.setItem(PENDING_CAMPAIGNS_KEY, JSON.stringify(campaigns));
}

function campaignResponseMessage(result, fallback) {
    return typeof result.detail === "string" ? result.detail :
        result.detail?.message || result.message || fallback;
}

async function createServerCampaign(server, campaign) {
    const params = new URLSearchParams({ execute: "false" });
    const fields = campaign.package_name
        ? ["campaign_id", "vin", "campaign_name", "target_ecu", "package_name"]
        : ["campaign_id", "vin", "campaign_name",
            "sgw_firmware", "spaak_firmware"];
    fields.forEach(key => params.set(key, campaign[key] || ""));
    params.set("max_retries", String(campaign.max_retries || 0));
    params.set("initiation", campaign.initiation || "immediate");
    if (campaign.scheduled_at) params.set("scheduled_at", campaign.scheduled_at);
    params.set("description", campaign.description || "");
    const response = await fetch(server + "/campaign?" + params, { method: "POST" });
    const result = await response.json();
    if (!response.ok || !["created", "scheduled"].includes(result.status)) {
        throw new Error(campaignResponseMessage(result, "Unable to create campaign"));
    }
    return result;
}

const CAMPAIGN_STATES = [
    { key: "created", label: "Created", color: "#60a5fa" },
    { key: "running", label: "Running", color: "#fbbf24" },
    { key: "executed", label: "Executed", color: "#34d399" },
    { key: "failed", label: "Failed", color: "#f87171" },
    { key: "closed", label: "Closed", color: "#a1a1aa" },
    { key: "stopped", label: "Stopped", color: "#fb923c" },
    { key: "other", label: "Other", color: "#e879f9" }
];

function campaignState(status) {
    const value = String(status || "").trim().toLowerCase();
    if (["pending", "created", "scheduled"].includes(value)) return "created";
    if (["completed", "executed"].includes(value)) return "executed";
    if (["stopped", "cancelled", "canceled"].includes(value)) return "stopped";
    if (value === "closed") return "closed";
    if (value.includes("fail") || value === "error") return "failed";
    if (["sent", "acknowledged", "running", "executing", "in_progress", "waiting_retry", "waiting_vehicle"].includes(value) ||
        value.startsWith("downloading")) return "running";
    return "other";
}

function mergeCampaigns(serverCampaigns) {
    return [...new Map([...getPendingCampaigns(), ...serverCampaigns]
        .map(campaign => [campaign.campaign_id, campaign])).values()];
}

let campaignChartObserver;
let campaignChartData = [];
let campaignChartSelection = null;

function drawCampaignPie() {
    const canvas = document.getElementById("campaignStatusChart");
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const scale = window.devicePixelRatio || 1;
    canvas.width = width * scale;
    canvas.height = height * scale;
    const context = canvas.getContext("2d");
    context.scale(scale, scale);
    const total = campaignChartData.reduce((sum, state) => sum + state.count, 0);
    if (!total) return;
    let angle = -Math.PI / 2;
    const radius = Math.max(0, Math.min(width, height) / 2 - 4);
    const innerRadius = radius * 0.52;
    const centerX = width / 2;
    const centerY = height / 2;
    campaignChartData.forEach(state => {
        if (!state.count) return;
        const end = angle + state.count / total * Math.PI * 2;
        context.beginPath();
        context.arc(centerX, centerY, radius, angle, end);
        context.arc(centerX, centerY, innerRadius, end, angle, true);
        context.closePath();
        context.fillStyle = state.color;
        context.fill();
        context.strokeStyle = "#111827";
        context.lineWidth = 3;
        context.stroke();
        angle = end;
    });
    context.textAlign = "center";
    context.textBaseline = "middle";
    const selected = campaignChartData.find(state => state.key === campaignChartSelection && state.count);
    context.fillStyle = "#f9fafb";
    if (selected) {
        const share = Math.round(selected.count / total * 100);
        const textWidth = innerRadius * 1.7;
        context.font = "600 12px sans-serif";
        context.fillText(selected.label, centerX, centerY - 13, textWidth);
        context.font = "500 11px sans-serif";
        context.fillText(`${selected.count} campaigns`, centerX, centerY + 1, textWidth);
        context.fillText(`${share}%`, centerX, centerY + 15, textWidth);
    } else {
        const iconScale = Math.min(1, innerRadius / 42);
        context.save();
        context.translate(centerX, centerY);
        context.scale(iconScale, iconScale);
        context.lineWidth = 2.2;
        context.lineCap = "round";
        context.lineJoin = "round";
        context.strokeStyle = "#34d399";
        [6, 11].forEach(signalRadius => {
            context.beginPath();
            context.arc(0, -13, signalRadius, Math.PI * 1.18, Math.PI * 1.82);
            context.stroke();
        });
        context.beginPath();
        context.arc(0, -13, 1.5, 0, Math.PI * 2);
        context.fillStyle = "#34d399";
        context.fill();

        context.strokeStyle = "#f9fafb";
        context.beginPath();
        context.moveTo(-20, 10);
        context.lineTo(-16, 3);
        context.quadraticCurveTo(-15, 1, -12, 1);
        context.lineTo(-7, 1);
        context.lineTo(-2, -5);
        context.quadraticCurveTo(-1, -6, 2, -6);
        context.lineTo(8, -6);
        context.quadraticCurveTo(10, -6, 12, -4);
        context.lineTo(17, 3);
        context.quadraticCurveTo(20, 4, 20, 7);
        context.lineTo(20, 11);
        context.lineTo(-20, 11);
        context.closePath();
        context.stroke();
        [-11, 11].forEach(wheelX => {
            context.clearRect(wheelX - 4, 6, 8, 9);
            context.beginPath();
            context.arc(wheelX, 10, 3.5, 0, Math.PI * 2);
            context.stroke();
        });
        context.restore();
    }
}

function campaignChartStateAt(event) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const centerX = bounds.width / 2;
    const centerY = bounds.height / 2;
    const x = event.clientX - bounds.left - centerX;
    const y = event.clientY - bounds.top - centerY;
    const distance = Math.hypot(x, y);
    const radius = Math.min(bounds.width, bounds.height) / 2 - 4;
    const innerRadius = radius * 0.52;
    if (distance < innerRadius || distance > radius) return null;

    const total = campaignChartData.reduce((sum, state) => sum + state.count, 0);
    let angle = (Math.atan2(y, x) + Math.PI / 2 + Math.PI * 2) % (Math.PI * 2);
    for (const state of campaignChartData) {
        if (!state.count) continue;
        const sliceAngle = state.count / total * Math.PI * 2;
        if (angle < sliceAngle) return state.key;
        angle -= sliceAngle;
    }
    return null;
}

function selectCampaignChartState(key) {
    if (campaignChartSelection === key) return;
    campaignChartSelection = key;
    drawCampaignPie();
}

function renderCampaignChart(campaigns) {
    const counts = Object.fromEntries(CAMPAIGN_STATES.map(state => [state.key, 0]));
    if (Array.isArray(campaigns)) {
        campaigns.forEach(campaign => counts[campaignState(campaign.status)]++);
    } else {
        Object.entries(campaigns || {}).forEach(([key, count]) => {
            if (key in counts) counts[key] = Number(count) || 0;
        });
    }
    const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
    const states = CAMPAIGN_STATES.filter(state => state.key !== "other" || counts.other);
    const outcomes = counts.executed + counts.failed;
    document.getElementById("campaignSummary").innerHTML = `
        <div><span>Awaiting execution</span><strong>${counts.created}</strong></div>
        <div><span>Execution success</span><strong>${outcomes ? Math.round(counts.executed / outcomes * 100) + "%" : "-"}</strong></div>
        <div><span>Needs attention</span><strong>${counts.failed}</strong></div>
    `;
    document.getElementById("campaignLegend").innerHTML = states.map(state => `
        <li><span class="campaignSwatch" style="background:${state.color}"></span>
            <span class="campaignStateLabel">${state.label}</span>
            <span class="campaignStateBar" aria-hidden="true"><span style="width:${total ? counts[state.key] / total * 100 : 0}%;background:${state.color}"></span></span>
            <strong>${counts[state.key]} <small>(${total ? Math.round(counts[state.key] / total * 100) : 0}%)</small></strong></li>
    `).join("");
    const empty = document.getElementById("campaignChartEmpty");
    empty.hidden = total > 0;
    empty.textContent = "No campaigns";
    campaignChartData = states.map(state => ({ ...state, count: counts[state.key] }));
    const canvas = document.getElementById("campaignStatusChart");
    canvas.setAttribute("aria-label", campaignChartData.map(state => `${state.label}: ${state.count}`).join(", "));
    drawCampaignPie();
    if (!campaignChartObserver) {
        campaignChartObserver = new ResizeObserver(drawCampaignPie);
        campaignChartObserver.observe(canvas);
        canvas.addEventListener("pointermove", event => {
            if (event.pointerType !== "touch") selectCampaignChartState(campaignChartStateAt(event));
        });
        canvas.addEventListener("pointerleave", event => {
            if (event.pointerType !== "touch") selectCampaignChartState(null);
        });
        canvas.addEventListener("pointerdown", event => {
            if (event.pointerType === "touch") selectCampaignChartState(campaignChartStateAt(event));
        });
    }
}

function logout(){

    sessionStorage.removeItem(
        "fota_logged_in"
    );

    window.location =
        "login.html";
}