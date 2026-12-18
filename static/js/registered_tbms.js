const SERVER = "https://fota-server-v3-0.onrender.com";

let tbms = null;
let onlineTBMs = [];
const VEHICLE_PAGE_SIZE = 5;
let visibleVehicleCount = VEHICLE_PAGE_SIZE;
let vehicleSearch = "";
let renderedCards = "";

async function loadTBMs() {
    const loadStatus = document.getElementById("vehicleLoadStatus");

    try {

        const tbmResponse =
            await fetch(
                SERVER + "/registered_tbms",
                {
                    cache: "no-store"
                }
            );

        if (!tbmResponse.ok) throw new Error("Unable to load registered vehicles");

        const registered =
            await tbmResponse.json();

        const onlineResponse =
            await fetch(
                SERVER + "/tbms",
                {
                    cache: "no-store"
                }
            );

        if (!onlineResponse.ok) throw new Error("Unable to load connected vehicles");

        const online =
            await onlineResponse.json();

        if (!Array.isArray(registered) || !Array.isArray(online?.online_tbms)) {
            throw new Error("Unexpected vehicle list response");
        }

        tbms = registered;
        onlineTBMs =
            online.online_tbms;

        renderVehicles();
        if (loadStatus.textContent) loadStatus.textContent = "";

    }
    catch(e){

        console.error(e);
        const message = tbms ?
            "Unable to refresh vehicles. Showing the last loaded data." : "Unable to load vehicles. Refresh to retry.";
        if (loadStatus.textContent !== message) loadStatus.textContent = message;
        if (!tbms) document.getElementById("vehicleDirectoryState").hidden = true;

    }

}

function renderVehicles(){
    if (!tbms) return;
    const search = document.getElementById("searchVIN").value.trim().toLowerCase();
    if (search !== vehicleSearch) {
        visibleVehicleCount = VEHICLE_PAGE_SIZE;
        vehicleSearch = search;
    }
    const filtered = tbms.filter(tbm => tbm.vin.toLowerCase().includes(search));
    const cards = filtered.slice(0, visibleVehicleCount).map(tbm => {
        const online = onlineTBMs.includes(tbm.vin);
        const vin = escapePlatformText(tbm.vin);
        const added = new Date(tbm.added_on);
        const addedLabel = tbm.added_on && Number.isFinite(added.getTime()) ?
            `<time datetime="${added.toISOString()}">${escapePlatformText(added.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" }))}
                <small>${escapePlatformText(added.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", timeZoneName: "short" }))}</small></time>` : "Unavailable";
        return `<li class="vehicleCard${online ? " vehicleCardConnected" : ""}">
            <div class="vehicleCardIdentity">
                <span class="vehicleCardLabel">Vehicle VIN</span>
                <h3 class="vehicleVin">${vin}</h3>
            </div>
            <span class="vehicleStatus ${online ? "status-online" : "status-offline"}">${online ? "Connected" : "Offline"}</span>
            <dl class="vehicleCardDate"><dt>Registered</dt><dd>${addedLabel}</dd></dl>
            <div class="vehicleActions">
                <a class="secondary vehicleDetailsLink" href="vehicle_details.html?vin=${encodeURIComponent(tbm.vin)}" aria-label="Details for vehicle ${vin}">Details <span aria-hidden="true">&rarr;</span></a>
                <button class="deleteBtn" type="button" data-delete-vin="${vin}" aria-label="Delete vehicle ${vin}">Delete</button>
            </div>
        </li>`;
    }).join("");
    const list = document.getElementById("tbmList");
    if (cards !== renderedCards) {
        list.innerHTML = cards;
        renderedCards = cards;
    }
    list.hidden = !filtered.length;
    const state = document.getElementById("vehicleDirectoryState");
    const stateLabel = search ? "No matching vehicles" : "No registered vehicles";
    if (!filtered.length && state.textContent !== stateLabel) state.textContent = stateLabel;
    state.hidden = filtered.length > 0;
    document.getElementById("registeredCount").textContent = tbms.length;
    document.getElementById("onlineCount").textContent = onlineTBMs.length;
    const shownCount = Math.min(visibleVehicleCount, filtered.length);
    const countLabel = `Showing ${shownCount} of ${filtered.length} vehicles`;
    const countElement = document.getElementById("vehicleVisibleCount");
    if (countElement.textContent !== countLabel) countElement.textContent = countLabel;
    document.getElementById("vehiclePagination").hidden = filtered.length <= VEHICLE_PAGE_SIZE;
    document.getElementById("loadMoreVehicles").hidden = shownCount >= filtered.length;
}

document.getElementById("loadMoreVehicles").addEventListener("click", () => {
    visibleVehicleCount += VEHICLE_PAGE_SIZE;
    renderVehicles();
});

document.getElementById("tbmList").addEventListener("click", event => {
    const button = event.target.closest("button[data-delete-vin]");
    if (button) deleteTBM(button.dataset.deleteVin);
});

async function addTBM(){

    const vin =
        document
        .getElementById(
            "vin"
        )
        .value
        .trim();

    if(!vin){

        alert("Enter VIN");

        return;
    }

    const params =
        new URLSearchParams();

    params.append(
        "vin",
        vin
    );

    const response =
        await fetch(

            SERVER +
            "/register_tbm?" +
            params.toString(),

            {
                method:"POST"
            }

        );

    const result =
        await response.json();

    if(result.status=="success"){

        alert(
            "TBM Registered"
        );

        loadTBMs();

    }else{

        alert(
            result.status
        );

    }

}

async function deleteTBM(vin){

    if(
        !confirm(
            "Delete "+vin+" ?"
        )
    ){
        return;
    }

    await fetch(

        SERVER+
        "/registered_tbm/"+encodeURIComponent(vin),

        {
            method:"DELETE"
        }

    );

    loadTBMs();

}

loadTBMs();

setInterval(

    loadTBMs,

    3000

);
