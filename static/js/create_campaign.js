const SERVER = "https://fota-server-v3-0.onrender.com";
let campaignCreationInProgress = false;
let availablePackages = new Set();

async function createCampaign() {
    if (campaignCreationInProgress) return;

    const campaignId =
        document.getElementById(
            "campaignId"
        ).value.trim();

    const vin =
        document.getElementById(
            "vin"
        ).value.trim();

    const campaignName =
        document.getElementById(
            "campaignName"
        ).value.trim();

    const targetEcu = document.getElementById("targetEcu").value;
    const packageName = document.getElementById("packageName").value;

    const enableRetry = document.querySelector('input[name="retryMode"]:checked').value === "limited";
    const retryCount = Number(document.getElementById("retryCount").value);
    if (enableRetry && !(Number.isInteger(retryCount) && retryCount >= 1 && retryCount <= 10)) {
        alert("Number of retries must be between 1 and 10");
        return;
    }

    const initiation = document.querySelector('input[name="initiation"]:checked').value;
    let scheduledAt = "";
    if (initiation === "scheduled") {
        const scheduledTime = new Date(document.getElementById("scheduledAt").value).getTime();
        if (!Number.isFinite(scheduledTime)) {
            alert("Select the scheduled start date and time");
            return;
        }
        if (scheduledTime <= Date.now()) {
            alert("Scheduled start must be in the future");
            return;
        }
        scheduledAt = String(Math.floor(scheduledTime / 1000));
    }
    const description = document.getElementById("campaignDescription").value.trim();

    if (!campaignId) {

        alert("Enter Campaign ID");

        return;
    }

    if (!vin) {

        alert("Enter VIN");

        return;
    }

    if (!campaignName) {

        alert("Enter Campaign Name");

        return;
    }

    if (!["SGW", "SPAAK", "BOTH"].includes(targetEcu)) {
        alert("Select an ECU");
        return;
    }
    if (!availablePackages.has(packageName)) {
        alert("Select an available package folder");
        return;
    }

    campaignCreationInProgress = true;
    const submitButton = document.getElementById("createCampaignButton");
    submitButton.disabled = true;
    submitButton.textContent = "Creating...";

    try {

        if (getPendingCampaigns().some(campaign => campaign.campaign_id === campaignId)) {
            alert("A pending campaign with this ID already exists");
            return;
        }

        await createServerCampaign(SERVER, {
            campaign_id: campaignId,
            vin: vin,
            campaign_name: campaignName,
            target_ecu: targetEcu,
            package_name: packageName,
            max_retries: enableRetry ? retryCount : 0,
            initiation: initiation,
            scheduled_at: scheduledAt,
            description: description
        });

        alert(initiation === "scheduled" ?
            `Campaign scheduled. It will execute automatically at ${new Date(Number(scheduledAt) * 1000).toLocaleString()}.` :
            "Campaign created. Open the campaign details and select Execute to send the package name.");
        window.location = "CampaignHistory.html";

    }
    catch (e) {

        alert(
            "Error : " + e
        );

        console.error(e);
    }
    finally {
        campaignCreationInProgress = false;
        submitButton.disabled = false;
        submitButton.textContent = "Create Campaign";
    }
}

const INITIATION_HINTS = {
    immediate: "Execute queues the campaign. It starts on the matching VIN's next authenticated ping, even if already connected. Other inventory values are not compared.",
    scheduled: "At the scheduled time (no Execute click), the campaign queues until the matching VIN's next authenticated ping. Other inventory values are not compared."
};

function updateAdvancedSettings(event) {
    const initiation = document.querySelector('input[name="initiation"]:checked').value;
    const schedulerRow = document.getElementById("schedulerRow");
    schedulerRow.hidden = initiation !== "scheduled";
    schedulerRow.style.display = schedulerRow.hidden ? "none" : "";
    document.getElementById("initiationHint").textContent = INITIATION_HINTS[initiation];
    const limited = document.querySelector('input[name="retryMode"]:checked').value === "limited";
    const retryCountRow = document.getElementById("retryCountRow");
    retryCountRow.hidden = !limited;
    retryCountRow.style.display = limited ? "" : "none";
    if (initiation !== "scheduled") schedulePicker.close();
}

const schedulePicker = (() => {
    const hidden = document.getElementById("scheduledAt");
    const display = document.getElementById("scheduledAtDisplay");
    const popup = document.getElementById("schedulePicker");
    const pad = value => String(value).padStart(2, "0");
    const weekdays = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
    let viewYear, viewMonth, selected, errorText = "";

    function defaultDate() {
        const date = new Date(Date.now() + 10 * 60000);
        date.setMinutes(Math.ceil(date.getMinutes() / 5) * 5, 0, 0);
        return date;
    }

    function render() {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const offset = (new Date(viewYear, viewMonth, 1).getDay() + 6) % 7;
        const days = new Date(viewYear, viewMonth + 1, 0).getDate();
        const isCurrentMonth = viewYear === today.getFullYear() && viewMonth === today.getMonth();
        const cells = Array.from({ length: offset }, () => "<span></span>");
        for (let day = 1; day <= days; day++) {
            const date = new Date(viewYear, viewMonth, day);
            const classes = [
                date.getTime() === today.getTime() ? "today" : "",
                selected && date.toDateString() === selected.toDateString() ? "selected" : ""
            ].join(" ");
            cells.push(`<button type="button" class="${classes}" data-day="${day}" ${date < today ? "disabled" : ""}>${day}</button>`);
        }
        const options = (count, step, current) => Array.from({ length: count / step }, (_, index) =>
            `<option value="${index * step}" ${index * step === current ? "selected" : ""}>${pad(index * step)}</option>`).join("");
        popup.innerHTML = `
            <div class="scheduleHeader">
                <button type="button" data-action="prev" aria-label="Previous month" ${isCurrentMonth ? "disabled" : ""}>&#8249;</button>
                <strong>${new Date(viewYear, viewMonth).toLocaleString(undefined, { month: "long", year: "numeric" })}</strong>
                <button type="button" data-action="next" aria-label="Next month">&#8250;</button>
            </div>
            <div class="scheduleGrid">${weekdays.map(day => `<span class="weekday">${day}</span>`).join("")}${cells.join("")}</div>
            <div class="scheduleTime">
                <span>Time</span>
                <select data-part="hour" aria-label="Hour">${options(24, 1, selected.getHours())}</select>
                <b>:</b>
                <select data-part="minute" aria-label="Minute">${options(60, 5, selected.getMinutes() - selected.getMinutes() % 5)}</select>
            </div>
            <p class="scheduleError" role="alert">${errorText}</p>
            <div class="scheduleActions">
                <button type="button" class="secondary" data-action="cancel">Cancel</button>
                <button type="button" class="primary" data-action="apply">Apply</button>
            </div>`;
    }

    function open() {
        selected = hidden.value ? new Date(hidden.value) : defaultDate();
        viewYear = selected.getFullYear();
        viewMonth = selected.getMonth();
        errorText = "";
        render();
        popup.classList.remove("above");
        popup.hidden = false;
        const wrapTop = display.getBoundingClientRect().top;
        if (popup.getBoundingClientRect().bottom > window.innerHeight && wrapTop > popup.offsetHeight + 8) {
            popup.classList.add("above");
        } else if (popup.getBoundingClientRect().bottom > window.innerHeight) {
            popup.scrollIntoView({ block: "nearest" });
        }
        display.setAttribute("aria-expanded", "true");
        popup.querySelector(".selected, [data-day]:not([disabled])")?.focus();
    }

    function close() {
        popup.hidden = true;
        display.setAttribute("aria-expanded", "false");
    }

    function apply() {
        if (selected.getTime() <= Date.now()) {
            errorText = "Choose a time in the future.";
            render();
            return;
        }
        hidden.value = `${selected.getFullYear()}-${pad(selected.getMonth() + 1)}-${pad(selected.getDate())}` +
            `T${pad(selected.getHours())}:${pad(selected.getMinutes())}`;
        display.value = selected.toLocaleString(undefined, {
            weekday: "short", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit"
        });
        refreshCampaignPreview();
        close();
        display.focus();
    }

    popup.addEventListener("click", event => {
        const button = event.target.closest("button");
        if (!button || button.disabled) return;
        if (button.dataset.day) {
            selected = new Date(viewYear, viewMonth, Number(button.dataset.day), selected.getHours(), selected.getMinutes());
            errorText = "";
            render();
            popup.querySelector(".selected")?.focus();
            return;
        }
        const action = button.dataset.action;
        if (action === "prev" || action === "next") {
            const view = new Date(viewYear, viewMonth + (action === "next" ? 1 : -1));
            viewYear = view.getFullYear();
            viewMonth = view.getMonth();
            render();
        } else if (action === "cancel") {
            close();
            display.focus();
        } else if (action === "apply") {
            apply();
        }
    });

    popup.addEventListener("change", event => {
        const part = event.target.dataset.part;
        if (part === "hour") selected.setHours(Number(event.target.value));
        if (part === "minute") selected.setMinutes(Number(event.target.value));
        errorText = "";
    });

    display.addEventListener("click", () => popup.hidden ? open() : close());
    display.addEventListener("keydown", event => {
        if (["Enter", " ", "ArrowDown"].includes(event.key)) {
            event.preventDefault();
            open();
        }
    });
    document.addEventListener("keydown", event => {
        if (event.key === "Escape" && !popup.hidden) {
            close();
            display.focus();
        }
    });
    document.addEventListener("mousedown", event => {
        if (!popup.hidden && !event.target.closest(".schedulePickerWrap")) close();
    });

    return { open, close };
})();

document.addEventListener("change", event => {
    if (["initiation", "retryMode"].includes(event.target.name)) updateAdvancedSettings(event);
});

updateAdvancedSettings();

function autoGenerateCampaignFields() {

    const vin =
        document.getElementById("vin").value;

    if (!vin)
        return;

    const now = new Date();

    const date =
        now.getFullYear().toString() +
        String(now.getMonth() + 1).padStart(2, "0") +
        String(now.getDate()).padStart(2, "0");

    const time =
        String(now.getHours()).padStart(2, "0") +
        String(now.getMinutes()).padStart(2, "0");

    document.getElementById("campaignId").value =
        `CMP_${vin}_${date}_${time}`;

    document.getElementById("campaignName").value =
        `${vin} - Package Campaign`;
}

async function loadVINs() {

    const [registeredResponse, onlineResponse] = await Promise.all([
        fetch(SERVER + "/registered_tbms"),
        fetch(SERVER + "/tbms")
    ]);
    if (!registeredResponse.ok || !onlineResponse.ok) throw new Error("Unable to load registered vehicles");
    const registered = await registeredResponse.json();
    const online = new Set((await onlineResponse.json()).online_tbms);

    const select = document.getElementById("vin");

    select.innerHTML =
        '<option value="">Select Registered VIN</option>';

    registered.forEach(({ vin }) => {

        const option = document.createElement("option");

        option.value = vin;
        option.textContent = `${vin} (${online.has(vin) ? "Online" : "Offline"})`;

        select.appendChild(option);

    });
}

async function loadPackages() {
    const select = document.getElementById("packageName");
    const status = document.getElementById("packageStatus");
    const refresh = document.getElementById("reloadPackages");
    const selected = select.value;
    availablePackages.clear();
    select.disabled = true;
    refresh.disabled = true;
    select.replaceChildren(new Option("Loading packages...", ""));
    status.textContent = "Loading package folders from GitHub...";
    status.dataset.error = "false";
    refreshCampaignPreview();
    try {
        const response = await fetch(SERVER + "/packages", { cache: "no-store" });
        const result = await response.json();
        if (!response.ok) throw new Error(campaignResponseMessage(result, "Unable to load packages"));
        if (!Array.isArray(result.packages) || !result.packages.every(name => typeof name === "string" && name)) {
            throw new Error("Server returned an invalid package list");
        }
        availablePackages = new Set(result.packages);
        select.replaceChildren(new Option(availablePackages.size ? "Select package" : "No packages available", ""));
        availablePackages.forEach(name => select.add(new Option(name, name)));
        select.disabled = !availablePackages.size;
        if (availablePackages.has(selected)) select.value = selected;
        status.textContent = availablePackages.size
            ? "Folders from NAG-S-RAJ/Packages. Only the folder name is sent; no download or flashing."
            : "No package folders found. Add folders containing a placeholder file to the repository, then refresh.";
    } catch (error) {
        console.error(error);
        select.replaceChildren(new Option("Packages unavailable", ""));
        status.textContent = "Unable to load packages: " + error.message;
        status.dataset.error = "true";
    } finally {
        refresh.disabled = false;
        refreshCampaignPreview();
    }
}

function refreshCampaignPreview() {
    const vin = document.getElementById("vin").value.trim();
    const campaignId = document.getElementById("campaignId").value.trim();
    const campaignName = document.getElementById("campaignName").value.trim();
    const initiation = document.querySelector('input[name="initiation"]:checked').value;
    const scheduledValue = document.getElementById("scheduledAt").value;
    const scheduledTime = scheduledValue ? new Date(scheduledValue).getTime() : NaN;
    const launchReady = initiation !== "scheduled" ||
        Number.isFinite(scheduledTime) && scheduledTime > Date.now();
    const targetEcu = document.getElementById("targetEcu").value;
    const packageName = document.getElementById("packageName").value;
    const selectedEcus = ["SGW", "SPAAK"].map(name => {
        const enabled = targetEcu === name || targetEcu === "BOTH";
        const previewRow = document.querySelector(`[data-preview-ecu="${name}"]`);
        const chip = document.querySelector(`[data-preview-chip="${name}"]`);
        previewRow.dataset.selected = String(enabled);
        chip.dataset.selected = String(enabled);
        document.getElementById("preview" + name).textContent = enabled
            ? packageName || "Package needed"
            : "Not selected";
        return { enabled };
    }).filter(ecu => ecu.enabled);
    const detailsReady = Boolean(vin && campaignId && campaignName);
    const packageReady = selectedEcus.length > 0 && availablePackages.has(packageName);
    const completedSteps = [
        detailsReady,
        detailsReady && packageReady,
        detailsReady && packageReady && launchReady
    ];
    const readySteps = completedSteps.filter(Boolean).length;
    const progress = Math.round(readySteps / completedSteps.length * 100);
    const ready = readySteps === completedSteps.length;

    document.getElementById("campaignPreviewTitle").textContent = campaignName || "New package campaign";
    document.getElementById("previewCampaignId").textContent = campaignId || "Campaign ID will appear here";
    document.getElementById("previewVin").textContent = vin || "Choose a vehicle";
    document.getElementById("previewEcuCount").textContent = `${selectedEcus.length} selected`;
    document.getElementById("previewPackage").textContent = packageName || "Choose a package";
    document.getElementById("previewLaunch").textContent = initiation === "scheduled"
        ? launchReady
            ? new Date(scheduledTime).toLocaleString(undefined, {
                day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit"
            })
            : "Choose a start time"
        : "Immediate";
    const readiness = document.getElementById("campaignReadiness");
    readiness.textContent = ready ? "Ready to create" : "In progress";
    readiness.dataset.state = ready ? "ready" : "draft";
    document.getElementById("campaignProgressText").textContent = `${progress}% ready`;
    document.getElementById("campaignProgress").setAttribute("aria-valuenow", String(progress));
    document.getElementById("campaignProgressBar").style.width = `${progress}%`;

    const firstIncomplete = completedSteps.indexOf(false);
    document.querySelectorAll(".campaignSetupSteps li").forEach((step, index) => {
        const complete = completedSteps[index];
        step.dataset.state = complete ? "complete" : index === firstIncomplete ? "active" : "waiting";
        if (index === firstIncomplete) step.setAttribute("aria-current", "step");
        else step.removeAttribute("aria-current");
    });
}

const campaignForm = document.getElementById("createCampaignForm");
campaignForm.addEventListener("input", refreshCampaignPreview);
campaignForm.addEventListener("change", refreshCampaignPreview);
refreshCampaignPreview();

window.onload = () => {
    document.getElementById("reloadPackages").addEventListener("click", loadPackages);
    loadPackages();
    loadVINs().then(refreshCampaignPreview).catch(error => {
        console.error(error);
        document.getElementById("vin").innerHTML = '<option value="">Vehicles unavailable</option>';
        refreshCampaignPreview();
    });
};
