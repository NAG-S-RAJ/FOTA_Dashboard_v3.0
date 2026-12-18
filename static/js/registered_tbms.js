const SERVER = "https://fota-server-v3-0.onrender.com";

let tbms = [];
let onlineTBMs = [];
const VEHICLE_PAGE_SIZE = 5;
let visibleVehicleCount = VEHICLE_PAGE_SIZE;
let vehicleSearch = "";

async function loadTBMs() {

    try {

        const tbmResponse =
            await fetch(
                SERVER + "/registered_tbms",
                {
                    cache: "no-store"
                }
            );

        if (!tbmResponse.ok) throw new Error("Unable to load registered vehicles");

        tbms =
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

        onlineTBMs =
            online.online_tbms;

        renderTable();
        document.getElementById("vehicleLoadStatus").textContent = "";

    }
    catch(e){

        console.error(e);
        document.getElementById("vehicleLoadStatus").textContent = "Unable to load vehicles. Refresh to retry.";

    }

}

function renderTable(){
    const search = document.getElementById("searchVIN").value.trim().toLowerCase();
    if (search !== vehicleSearch) {
        visibleVehicleCount = VEHICLE_PAGE_SIZE;
        vehicleSearch = search;
    }
    const filtered = tbms.filter(tbm => tbm.vin.toLowerCase().includes(search));
    document.getElementById("tbmList").innerHTML = filtered.length ? filtered.slice(0, visibleVehicleCount).map(tbm => {
        const online = onlineTBMs.includes(tbm.vin);
        const vin = escapePlatformText(tbm.vin);
        const added = new Date(tbm.added_on);
        const addedLabel = tbm.added_on && Number.isFinite(added.getTime()) ?
            `<time datetime="${added.toISOString()}">${escapePlatformText(added.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "numeric" }))}
                <small>${escapePlatformText(added.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", timeZoneName: "short" }))}</small></time>` : "Unavailable";
        return `<tr>
            <td data-label="VIN"><a href="vehicle_details.html?vin=${encodeURIComponent(tbm.vin)}">${vin}</a></td>
            <td data-label="Status"><span class="${online ? "status-online" : "status-offline"}">${online ? "Connected" : "Offline"}</span></td>
            <td data-label="SGW version">${escapePlatformText(tbm.sgw_version)}</td>
            <td data-label="SPAAK version">${escapePlatformText(tbm.spaak_version)}</td>
            <td data-label="Registered" class="vehicleCreated">${addedLabel}</td>
            <td data-label="Actions"><button class="deleteBtn" data-delete-vin="${vin}" aria-label="Delete vehicle ${vin}">Delete</button></td>
        </tr>`;
    }).join("") : `<tr><td colspan="6" class="platformEmpty">${search ? "No matching vehicles" : "No registered vehicles"}</td></tr>`;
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
    renderTable();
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

    let sgw =
        document
        .getElementById(
            "sgwVersion"
        )
        .value
        .trim();
    
    let spaak =
        document
        .getElementById(
            "spaakVersion"
        )
        .value
        .trim();
    
    if (sgw && !sgw.includes(".")) {
        sgw = Number(sgw).toFixed(1);
    }
    
    if (spaak && !spaak.includes(".")) {
        spaak = Number(spaak).toFixed(1);
    }

    if(!vin){

        alert("Enter VIN");

        return;
    }

    if(!sgw){

        alert("Enter SGW Version");

        return;
    }

    if(!spaak){

        alert("Enter SPAAK Version");

        return;
    }

    const params =
        new URLSearchParams();

    params.append(
        "vin",
        vin
    );

    params.append(
        "sgw_version",
        sgw
    );

    params.append(
        "spaak_version",
        spaak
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

function filterTBMs(){

    renderTable();

}

loadTBMs();

setInterval(

    loadTBMs,

    3000

);
