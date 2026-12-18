const SERVER = "https://fota-server-v3-0.onrender.com";
const vehicleVin = new URLSearchParams(location.search).get("vin") || "";
const VEHICLE_REFRESH_MS = 30000;
const INVENTORY_GROUPS = [
    ["hardwareInventory", [
        ["ecu_id", "ECU ID"],
        ["sgw_serial_number", "SGW serial number"],
        ["hw_part_number", "HW part number"]
    ]],
    ["softwareInventory", [
        ["sgw_scomo_id", "SGW SCOMO ID"],
        ["unified_sw_part_number", "Unified SW part number"],
        ["proxi_model_yr", "Proxi model year (raw)"]
    ]]
];

const refreshVehicle = document.getElementById("refreshVehicle");
const vehicleStatus = document.getElementById("vehicleDetailStatus");
const vehicleSummary = document.getElementById("vehicleSummary");
const connectionBadge = document.getElementById("overviewConnection");
const lastChecked = document.getElementById("vehicleLastChecked");
const inventorySection = document.getElementById("vehicleInventory");
const inventoryFormat = document.getElementById("inventoryFormat");
let currentVehicle = null;
let inventorySignature;
let refreshTimer;
let refreshInProgress = false;

function visibleInventoryText(value) {
    return String(value).replace(/[\u0000-\u001f\u007f-\u009f]/g, character =>
        "\\x" + character.charCodeAt(0).toString(16).padStart(2, "0").toUpperCase());
}

function setVehicleStatus(message, isError = false) {
    vehicleStatus.classList.toggle("platformError", isError);
    if (vehicleStatus.textContent !== message) vehicleStatus.textContent = message;
}

function setConnection(connected, stale = false) {
    const text = `${connected ? "Connected" : "Offline"}${stale ? " (last known)" : ""}`;
    connectionBadge.dataset.connected = connected;
    connectionBadge.toggleAttribute("data-stale", stale);
    if (connectionBadge.textContent !== text) connectionBadge.textContent = text;
}

function validateInventory(inventory) {
    if (inventory === null) return;
    const fields = INVENTORY_GROUPS.flatMap(([, group]) => group);
    for (const [key] of fields) {
        const field = inventory[key];
        if (!field || typeof field.ansi !== "string" || typeof field.hex !== "string") {
            throw new Error("The server returned incomplete inventory details.");
        }
    }
}

function renderInventory() {
    const inventory = currentVehicle.inventory;
    const hasInventory = inventory !== null;
    document.getElementById("inventoryEmpty").hidden = hasInventory;
    inventoryFormat.hidden = !hasInventory;
    document.getElementById("inventoryGroups").hidden = !hasInventory;
    document.getElementById("inventoryNote").hidden = !hasInventory;
    if (!hasInventory) return;

    const showHex = inventoryFormat.querySelector(":checked").value === "hex";
    for (const [id, fields] of INVENTORY_GROUPS) {
        document.getElementById(id).innerHTML = fields.map(([key, label]) => {
            const field = inventory[key];
            const value = showHex ? field.hex : visibleInventoryText(field.ansi);
            return `<div><dt>${escapePlatformText(label)}</dt><dd><code>${escapePlatformText(value)}</code></dd></div>`;
        }).join("");
    }
}

function renderVehicleDetails(vehicle) {
    validateInventory(vehicle.inventory);

    const registered = vehicle.added_on ? new Date(vehicle.added_on) : null;
    document.getElementById("overviewRegistered").textContent =
        registered && Number.isFinite(registered.getTime()) ? registered.toLocaleString() : "Unavailable";
    setConnection(vehicle.vehicle_connected);
    const checkedTime = document.getElementById("vehicleCheckedTime");
    const now = new Date();
    checkedTime.dateTime = now.toISOString();
    checkedTime.textContent = now.toLocaleTimeString();

    currentVehicle = vehicle;
    const signature = JSON.stringify(vehicle.inventory);
    if (signature !== inventorySignature) {
        renderInventory();
        inventorySignature = signature;
    }
    vehicleSummary.hidden = false;
    inventorySection.hidden = false;
    lastChecked.hidden = false;
}

async function loadVehicleDetails(manual = false) {
    if (!vehicleVin || refreshInProgress) return;
    clearTimeout(refreshTimer);
    refreshInProgress = true;
    refreshVehicle.disabled = true;
    if (!currentVehicle || manual) setVehicleStatus(currentVehicle ? "Refreshing details..." : "Loading vehicle details...");

    let vehicleMissing = false;
    try {
        const response = await fetch(SERVER + "/registered_tbm/" + encodeURIComponent(vehicleVin), {
            cache: "no-store", signal: AbortSignal.timeout(10000)
        });
        if (!response.ok) throw new Error("Server returned " + response.status);
        const vehicle = await response.json();
        if (vehicle?.status === "not_found") {
            vehicleMissing = true;
            currentVehicle = null;
            vehicleSummary.hidden = true;
            inventorySection.hidden = true;
            lastChecked.hidden = true;
            setVehicleStatus("Vehicle not found. Return to the Vehicles list to select another VIN.", true);
            return;
        }
        if (vehicle?.vin !== vehicleVin || typeof vehicle.vehicle_connected !== "boolean"
                || !Object.hasOwn(vehicle, "inventory")) {
            throw new Error("Vehicle inventory API is unavailable. Deploy the updated server.");
        }
        renderVehicleDetails(vehicle);
        setVehicleStatus("");
    } catch (error) {
        if (currentVehicle) setConnection(currentVehicle.vehicle_connected, true);
        setVehicleStatus(`Unable to ${currentVehicle ? "refresh" : "load"} vehicle details: ${error.message}`, true);
    } finally {
        refreshInProgress = false;
        refreshVehicle.disabled = false;
        if (!vehicleMissing && document.visibilityState === "visible") {
            refreshTimer = setTimeout(loadVehicleDetails, VEHICLE_REFRESH_MS);
        }
    }
}

refreshVehicle.addEventListener("click", () => loadVehicleDetails(true));
inventoryFormat.addEventListener("change", renderInventory);
document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") loadVehicleDetails();
    else clearTimeout(refreshTimer);
});

if (vehicleVin) {
    document.title = `Vehicle ${vehicleVin} | FOTA Platform 3.0`;
    document.getElementById("vehicleVin").textContent = vehicleVin;
    loadVehicleDetails();
} else {
    setVehicleStatus("Open a vehicle from the Vehicles list.");
}
