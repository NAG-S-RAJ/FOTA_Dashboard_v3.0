const SERVER = "https://fota-server-v3-0.onrender.com";
const vehicleVin = new URLSearchParams(location.search).get("vin") || "";
const INVENTORY_FIELDS = [
    ["ecu_id", "ECU ID"],
    ["sgw_serial_number", "SGW serial number"],
    ["hw_part_number", "HW part number"],
    ["sgw_scomo_id", "SGW SCOMO ID"],
    ["unified_sw_part_number", "Unified SW part number"],
    ["proxi_model_yr", "Proxi model year (raw)"]
];

function visibleInventoryText(value) {
    return String(value).replace(/[\u0000-\u001f\u007f-\u009f]/g, character =>
        "\\x" + character.charCodeAt(0).toString(16).padStart(2, "0").toUpperCase());
}

function renderVehicleDetails(vehicle) {
    document.title = `Vehicle ${vehicle.vin}`;
    document.getElementById("vehicleVin").textContent = vehicle.vin;
    document.getElementById("overviewVin").textContent = vehicle.vin;
    document.getElementById("overviewConnection").textContent = vehicle.vehicle_connected ? "Connected" : "Offline";
    document.getElementById("overviewSgw").textContent = vehicle.sgw_version || "-";
    document.getElementById("overviewSpaak").textContent = vehicle.spaak_version || "-";
    const registered = vehicle.added_on ? new Date(vehicle.added_on) : null;
    document.getElementById("overviewRegistered").textContent =
        registered && Number.isFinite(registered.getTime()) ? registered.toLocaleString() : "Unavailable";

    const inventory = vehicle.inventory;
    document.getElementById("inventoryEmpty").hidden = inventory !== null;
    document.getElementById("inventoryTableContainer").hidden = inventory === null;
    document.getElementById("inventoryRows").innerHTML = inventory === null ? "" : INVENTORY_FIELDS.map(([key, label]) => {
        const field = inventory[key];
        if (!field || typeof field.ansi !== "string" || typeof field.hex !== "string") {
            throw new Error("The server returned incomplete inventory details.");
        }
        return `<tr>
            <th scope="row">${escapePlatformText(label)}</th>
            <td><code>${escapePlatformText(visibleInventoryText(field.ansi))}</code></td>
            <td><code>${escapePlatformText(field.hex)}</code></td>
        </tr>`;
    }).join("");
    document.getElementById("vehicleSummary").hidden = false;
    document.getElementById("vehicleInventory").hidden = false;
}

async function loadVehicleDetails() {
    const status = document.getElementById("vehicleDetailStatus");
    const refresh = document.getElementById("refreshVehicle");
    document.getElementById("vehicleSummary").hidden = true;
    document.getElementById("vehicleInventory").hidden = true;
    if (!vehicleVin) {
        document.getElementById("vehicleVin").textContent = "No VIN selected";
        status.textContent = "Open a vehicle from the Vehicles list.";
        refresh.disabled = true;
        return;
    }
    document.getElementById("vehicleVin").textContent = vehicleVin;
    status.textContent = "Loading vehicle details...";
    refresh.disabled = true;
    try {
        const response = await fetch(SERVER + "/registered_tbm/" + encodeURIComponent(vehicleVin), {
            cache: "no-store", signal: AbortSignal.timeout(10000)
        });
        if (!response.ok) throw new Error("Server returned " + response.status);
        const vehicle = await response.json();
        if (vehicle.status === "not_found") throw new Error("Vehicle not found.");
        if (vehicle.vin !== vehicleVin || !Object.hasOwn(vehicle, "inventory")) {
            throw new Error("Vehicle inventory API is unavailable. Deploy the updated server.");
        }
        renderVehicleDetails(vehicle);
        status.textContent = "";
    } catch (error) {
        status.textContent = "Unable to load vehicle details: " + error.message;
    } finally {
        refresh.disabled = false;
    }
}

document.getElementById("refreshVehicle").addEventListener("click", loadVehicleDetails);
loadVehicleDetails();
