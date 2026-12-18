const SERVER = "https://fota-server-v2-0.onrender.com";

async function loadLatestFirmware(){

    try{

        const response = await fetch(
            SERVER + "/latest_firmware"
        );

        if(!response.ok){
            throw new Error("HTTP " + response.status);
        }

        const data = await response.json();

        console.log("Latest:", data);

        const div = document.getElementById("latestFirmwareList");

        div.innerHTML = "";

        ["SGW","SPAAK"].forEach(ecu=>{

            const info = data[ecu] || {};

            div.innerHTML += `
                <div class="latestItem">
                        
                    <h3>${ecu}</h3>
                        
                    <p><b>Version</b> : ${escapePlatformText(info.version || "--")}</p>
                        
                    <p><b>File</b> : ${escapePlatformText(info.file || "--")}</p>
                        
                    <p><b>Uploaded</b> : ${escapePlatformText(info.uploaded_at || "--")}</p>
                        
                    ${
                                info.download_url && info.path
                                ? `<button class="downloadBtn" data-download-path="${escapePlatformText(info.path)}">
                             Download Firmware
                                    </button>`
                                : `<span class="firmwareMuted">
                             No firmware uploaded
                           </span>`
                    }
                
                </div>
                `;

        });

    }catch(e){

        console.error(e);

        document.getElementById("latestFirmwareList").innerHTML =
            '<p class="platformEmpty platformError">Unable to load latest firmware.</p>';

    }

}

async function uploadFirmware(){

    const ecu = document.getElementById("ecu").value;
    const version = document.getElementById("version").value.trim();
    const file = document.getElementById("firmwareFile").files[0];

    if(!version || !file){
        alert("Fill all fields");
        return;
    }

    const formData = new FormData();

    formData.append("ecu", ecu);
    formData.append("version", version);
    formData.append("file", file);

    try{

        const response = await fetch(

            SERVER +
            "/upload_firmware?ecu=" +
            encodeURIComponent(ecu) +
            "&version=" +
            encodeURIComponent(version),

            {
                method:"POST",
                body:formData
            }

        );

        const result = await response.json();

        console.log(result);

        if(result.status === "success"){

            alert("Firmware uploaded successfully.");

            loadLatestFirmware();
            loadHistory();

        }else{

            alert(result.message || JSON.stringify(result));

        }

    }catch(err){

        console.error(err);
        alert("Upload failed.");

    }

}

function downloadFirmware(path){

    window.open(
        SERVER +
        "/download_firmware?path=" +
        encodeURIComponent(path),
        "_blank"
    );

}

async function loadHistory(){
    try {

    const response =
        await fetch(
            SERVER +
            "/firmware_history"
        );

    if (!response.ok) throw new Error("Unable to load firmware history");

    const list =
        await response.json();

    const sgw =
        document.getElementById(
            "sgwFirmwareList"
        );

    const spaak =
        document.getElementById(
            "spaakFirmwareList"
        );

    sgw.innerHTML = "";
    spaak.innerHTML = "";

    list.forEach(item=>{

        const html = `

        <div class="historyItem">

            <div class="historyLeft">

                <b>${escapePlatformText(item.file)}</b>

                <span>

                    Version :
                    ${escapePlatformText(item.version)}

                </span>

            </div>

            <div class="historyRight">

                <button
                    class="downloadBtn"
                    data-download-path="${escapePlatformText(item.path)}">

                    Download

                </button>

            </div>

        </div>

        `;

        if(item.ecu === "SGW"){

            sgw.innerHTML += html;

        }else{

            spaak.innerHTML += html;

        }

    });

    if (!sgw.children.length) sgw.innerHTML = '<p class="platformEmpty">No SGW firmware releases</p>';
    if (!spaak.children.length) spaak.innerHTML = '<p class="platformEmpty">No SPAAK firmware releases</p>';
    } catch (error) {
        console.error(error);
        ["sgwFirmwareList", "spaakFirmwareList"].forEach(id => {
            document.getElementById(id).innerHTML = '<p class="platformEmpty platformError">Firmware history unavailable</p>';
        });
    }
}

document.addEventListener("click", event => {
    const button = event.target.closest("button[data-download-path]");
    if (button) downloadFirmware(button.dataset.downloadPath);
});

function refreshHistory(){

    loadLatestFirmware();

    loadHistory();

}

refreshHistory();
