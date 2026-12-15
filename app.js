(function(){
"use strict";
const $=id=>document.getElementById(id);
const videoInput=$("videoInput"),photoInput=$("photoInput");
let busy=false,resultFile=null,resultUrl=null,ffmpeg=null;
function toast(message){const el=$("toast");el.textContent=message;el.classList.add("show");clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove("show"),3500)}
function status(message){$("status").textContent=message}
function progress(value,message){$("percent").textContent=Math.round(value)+"%";$("progressBar").style.width=Math.max(0,Math.min(100,value))+"%";if(message)status(message)}
function openPanel(title,name){$("processPanel").hidden=false;$("resultActions").hidden=true;$("processTitle").textContent=title;$("fileName").textContent=name;progress(0,"Menyiapkan proses...");$("processPanel").scrollIntoView({behavior:"smooth",block:"nearest"})}
function validate(file,kind){const limit=(kind==="video"?599:100)*1024*1024;if(file.size>limit){toast("Ukuran file melewati batas "+(kind==="video"?599:100)+" MB.");return false}return true}
function chooseVideo(){if(!busy)videoInput.click()}
function choosePhoto(){if(!busy)photoInput.click()}
$("pickVideo").addEventListener("click",chooseVideo);
$("pickPhoto").addEventListener("click",choosePhoto);
videoInput.addEventListener("change",function(){const f=this.files&&this.files[0];if(f)processVideo(f);this.value=""});
photoInput.addEventListener("change",function(){const f=this.files&&this.files[0];if(f)processPhoto(f);this.value=""});

async function loadFFmpeg(){
 if(ffmpeg)return ffmpeg;
 status("Mengunduh mesin video FFmpeg. Proses pertama memerlukan internet...");
 // Import FFmpeg only when video processing is requested. UI, photo tools and galaxy
 // remain functional even if the CDN cannot be reached.
 const [{FFmpeg},{fetchFile,toBlobURL}]=await Promise.all([
  import("https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm/index.js"),
  import("https://cdn.jsdelivr.net/npm/@ffmpeg/util@0.12.1/dist/esm/index.js")
 ]);
 ffmpeg=new FFmpeg();
 ffmpeg.on("progress",({progress:p})=>{if(Number.isFinite(p))progress(Math.min(96,Math.max(2,p*96)),"Sedang mengolah video di perangkat...")});
 const base="https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/umd";
 const ffmpegPackage="https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm";
 // IMPORTANT: turn the FFmpeg class worker into a Blob URL. This avoids
 // the browser blocking a Worker loaded directly from the jsDelivr origin.
 const classWorkerURL=await toBlobURL(ffmpegPackage+"/worker.js","text/javascript");
 const coreURL=await toBlobURL(base+"/ffmpeg-core.js","text/javascript");
 const wasmURL=await toBlobURL(base+"/ffmpeg-core.wasm","application/wasm");
 await ffmpeg.load({classWorkerURL,coreURL,wasmURL});
 ffmpeg.__fetchFile=fetchFile;
 return ffmpeg;
}
async function processVideo(file){
 if(busy||!validate(file,"video"))return;
 busy=true;resultFile=null;openPanel("Memproses video",file.name);
 let inputName,outputName;
 try{
  const engine=await loadFFmpeg();
  inputName="ag_input_"+Date.now()+".mp4";outputName="AG_HD_MEDIA_1080p60.mp4";
  status("Memuat file ke memori browser. File besar membutuhkan RAM besar...");
  await engine.writeFile(inputName,await engine.__fetchFile(file));
  status("Mengonversi video ke 1080p, target 60 FPS, maksimal 90 detik...");
  const code=await engine.exec(["-i",inputName,"-t","90","-vf","scale=1920:1080:force_original_aspect_ratio=decrease:flags=lanczos,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,fps=60,format=yuv420p","-c:v","libx264","-preset","ultrafast","-crf","20","-c:a","aac","-b:a","160k","-movflags","+faststart",outputName]);
  if(code!==0)throw new Error("FFmpeg tidak berhasil mengolah file ini. Coba video yang lebih kecil atau MP4.");
  const data=await engine.readFile(outputName);
  finish(new Blob([data],{type:"video/mp4"}),outputName);
 }catch(err){progress(0,"Gagal: "+(err&&err.message?err.message:"mesin video tidak dapat dimuat."));toast("Video gagal diproses. Pastikan halaman dibuka melalui HTTPS dan internet aktif.");}
 finally{if(ffmpeg){try{if(inputName)await ffmpeg.deleteFile(inputName)}catch(e){}try{if(outputName)await ffmpeg.deleteFile(outputName)}catch(e){}}busy=false}
}
async function processPhoto(file){
 if(busy||!validate(file,"photo"))return;
 busy=true;resultFile=null;openPanel("Memproses foto",file.name);
 try{
  status("Membaca gambar...");
  let bitmap;
  if("createImageBitmap" in window)bitmap=await createImageBitmap(file);
  else bitmap=await new Promise((resolve,reject)=>{const img=new Image(),url=URL.createObjectURL(file);img.onload=()=>{URL.revokeObjectURL(url);resolve(img)};img.onerror=()=>reject(new Error("Format foto tidak dapat dibaca."));img.src=url});
  const sw=bitmap.width,sh=bitmap.height,scale=Math.min(1,3840/sw,2160/sh),w=Math.max(1,Math.round(sw*scale)),h=Math.max(1,Math.round(sh*scale));
  const canvas=document.createElement("canvas");canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext("2d");if(!ctx)throw new Error("Canvas tidak tersedia pada browser ini.");
  ctx.fillStyle="#fff";ctx.fillRect(0,0,w,h);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality="high";ctx.drawImage(bitmap,0,0,w,h);
  if(bitmap.close)bitmap.close();
  status("Menyimpan foto kualitas tinggi...");
  const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(new Error("Gagal membuat file foto.")),"image/jpeg",.94));
  canvas.width=1;canvas.height=1;
  finish(blob,"AG_HD_MEDIA_4K.jpg");
 }catch(err){progress(0,"Gagal: "+(err&&err.message?err.message:"foto tidak dapat diproses."));toast("Foto gagal diproses.");}
 finally{busy=false}
}
function finish(blob,name){
 if(resultUrl)URL.revokeObjectURL(resultUrl);
 resultFile=new File([blob],name,{type:blob.type});resultUrl=URL.createObjectURL(blob);
 $("downloadBtn").href=resultUrl;$("downloadBtn").download=name;
 $("processTitle").textContent="Pemrosesan selesai";
 progress(100,"Selesai · "+(blob.size/1048576).toFixed(2)+" MB. Silakan unduh atau bagikan.");
 $("resultActions").hidden=false;
}
$("shareBtn").addEventListener("click",async function(){
 if(!resultFile){toast("Belum ada hasil untuk dibagikan.");return}
 try{
  if(navigator.share&&(!navigator.canShare||navigator.canShare({files:[resultFile]})))await navigator.share({files:[resultFile],title:"AG HD MEDIA",text:"Hasil dari AG HD MEDIA"});
  else toast("Fitur berbagi file tidak didukung. Unduh hasil lalu bagikan dari Galeri.");
 }catch(err){if(err.name!=="AbortError")toast("Tidak dapat membuka menu berbagi. Silakan unduh hasilnya.")}
});

// Galaxy particles: independent from FFmpeg/CDN and controlled by the toggle.
const canvas=$("galaxy"),ctx=canvas.getContext("2d"),toggle=$("galaxyToggle");
let stars=[],raf=0,active=true,last=0;
function resize(){
 const dpr=Math.min(window.devicePixelRatio||1,1.5),w=window.innerWidth,h=window.innerHeight;
 canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);canvas.style.width=w+"px";canvas.style.height=h+"px";ctx.setTransform(dpr,0,0,dpr,0,0);
 stars=Array.from({length:Math.min(90,Math.max(35,Math.floor(w/5)))},()=>({x:Math.random()*w,y:Math.random()*h,len:2+Math.random()*8,speed:.45+Math.random()*1.5,alpha:.25+Math.random()*.65,size:.5+Math.random()*1.4}));
}
function draw(t){
 if(!active)return;
 if(t-last<24){raf=requestAnimationFrame(draw);return}last=t;
 const w=window.innerWidth,h=window.innerHeight;ctx.clearRect(0,0,w,h);
 for(const s of stars){ctx.beginPath();ctx.strokeStyle="rgba(143,196,255,"+s.alpha+")";ctx.lineWidth=s.size;ctx.moveTo(s.x,s.y);ctx.lineTo(s.x-s.len*.45,s.y+s.len);ctx.stroke();s.y+=s.speed;s.x-=s.speed*.22;if(s.y>h+12||s.x<-12){s.y=-12;s.x=Math.random()*w}}
 raf=requestAnimationFrame(draw);
}
function setGalaxy(on){active=!!on;cancelAnimationFrame(raf);if(!active){ctx.clearRect(0,0,window.innerWidth,window.innerHeight);return}last=0;raf=requestAnimationFrame(draw)}
toggle.addEventListener("change",()=>setGalaxy(toggle.checked));
window.addEventListener("resize",()=>{resize();setGalaxy(toggle.checked)});
if(window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches)toggle.checked=false;
resize();setGalaxy(toggle.checked);
})();
