(function(){
"use strict";
const $=id=>document.getElementById(id);
const videoInput=$("videoInput"),photoInput=$("photoInput");
let busy=false,resultFile=null,resultUrl=null,ffmpeg=null,ffmpegWorkerBlobURL=null;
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

async function withTimeout(promise,ms,label){
 let timer;
 try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(label+" melewati batas waktu "+Math.round(ms/1000)+" detik.")),ms)})])}
 finally{clearTimeout(timer)}
}
async function importFrom(url,label){
 status("Memuat komponen "+label+"...");
 return withTimeout(import(url),45000,"Memuat "+label);
}
async function importPackage(path,label){
 const urls=[
  "https://cdn.jsdelivr.net/npm/"+path,
  "https://esm.sh/"+path
 ];
 let last;
 for(const url of urls){try{return await importFrom(url,label)}catch(e){last=e}}
 throw new Error("Tidak dapat memuat "+label+" dari CDN. Periksa koneksi atau coba jaringan lain. Detail: "+(last?.message||"gagal"));
}
async function fetchBlobWithFallback(paths,mime,label,timeoutMs){
 let last;
 for(const url of paths){
  try{
   status("Mengunduh "+label+" dari "+new URL(url).hostname+"...");
   const response=await withTimeout(fetch(url,{cache:"force-cache",mode:"cors"}),timeoutMs,"Unduhan "+label);
   if(!response.ok)throw new Error("HTTP "+response.status);
   const blob=await withTimeout(response.blob(),timeoutMs,"Membaca "+label);
   if(!blob.size)throw new Error("File kosong");
   return URL.createObjectURL(new Blob([blob],{type:mime}));
  }catch(e){last=e;}
 }
 throw new Error("Gagal mengunduh "+label+" dari semua CDN. Periksa internet, VPN, atau pemblokir konten. Detail: "+(last?.message||"gagal"));
}
async function loadFFmpeg(){
 if(ffmpeg)return ffmpeg;
 status("Memuat library FFmpeg...");
 const ffmpegModule=await importPackage("@ffmpeg/ffmpeg@0.12.10/dist/esm/index.js","library FFmpeg");
 const utilModule=await importPackage("@ffmpeg/util@0.12.1/dist/esm/index.js","utilitas FFmpeg");
 ffmpeg=new ffmpegModule.FFmpeg();
 ffmpeg.on("progress",({progress:p})=>{
  if(Number.isFinite(p))progress(Math.min(96,Math.max(2,p*96)),"Sedang mengolah video di perangkat...");
 });
 const ffmpegBase="https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm";
 const workerSourceURLs=[
  ffmpegBase+"/worker.js",
  "https://unpkg.com/@ffmpeg/ffmpeg@0.12.10/dist/esm/worker.js"
 ];
 let workerText=null,lastWorkerError=null;
 for(const url of workerSourceURLs){
  try{
   status("Mengunduh komponen Worker...");
   const response=await withTimeout(fetch(url,{mode:"cors",cache:"force-cache"}),60000,"Unduhan Worker");
   if(!response.ok)throw new Error("HTTP "+response.status);
   workerText=await response.text();
   if(!workerText||workerText.length<1000)throw new Error("Isi Worker tidak lengkap");
   break;
  }catch(e){lastWorkerError=e;}
 }
 if(!workerText)throw new Error("Tidak dapat mengunduh Worker FFmpeg. "+(lastWorkerError?.message||"Periksa koneksi internet."));
 // worker.js adalah ES module dan mempunyai import relatif. Setelah menjadi Blob URL,
 // import relatif tidak lagi menunjuk ke folder CDN; ubah menjadi URL absolut.
 const esmBase="https://cdn.jsdelivr.net/npm/@ffmpeg/ffmpeg@0.12.10/dist/esm/";
 workerText=workerText
  .replace(/(["'])\.\/const\.js\1/g,'"'+esmBase+'const.js"')
  .replace(/(["'])\.\/errors\.js\1/g,'"'+esmBase+'errors.js"');
 if(/from\s*["']\.\/(?:const|errors)\.js["']/.test(workerText)){
  throw new Error("Worker FFmpeg masih memiliki import relatif yang tidak dapat diperbaiki.");
 }
 const workerURL=URL.createObjectURL(new Blob([workerText],{type:"text/javascript"}));
 ffmpegWorkerBlobURL=workerURL;
 const coreBase="https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.6/dist/esm";
 const coreURL=await fetchBlobWithFallback([
  coreBase+"/ffmpeg-core.js",
  "https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm/ffmpeg-core.js"
 ],"text/javascript","inti FFmpeg ESM",90000);
 const wasmURL=await fetchBlobWithFallback([
  coreBase+"/ffmpeg-core.wasm",
  "https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm/ffmpeg-core.wasm"
 ],"application/wasm","mesin WebAssembly FFmpeg",240000);
 try{
  status("Mengaktifkan FFmpeg ESM di Worker...");
  await withTimeout(ffmpeg.load({classWorkerURL:workerURL,coreURL,wasmURL}),180000,"Inisialisasi FFmpeg");
 }catch(e){
  URL.revokeObjectURL(workerURL);ffmpegWorkerBlobURL=null;
  throw new Error("Worker/inti FFmpeg gagal diaktifkan: "+(e?.message||e));
 }
 ffmpeg.__fetchFile=utilModule.fetchFile;
 status("Mesin video siap. Memulai pemrosesan...");
 return ffmpeg;
}
async function processVideo(file){
 if(busy||!validate(file,"video"))return;
 busy=true;resultFile=null;openPanel("Memproses video",file.name);
 let inputName,outputName;
 try{
  const engine=await loadFFmpeg();
  inputName="ag_input_"+Date.now()+".mp4";outputName="AG_HD_MEDIA_1080p.mp4";
  status("Memuat file ke memori browser. File besar membutuhkan RAM besar...");
  await engine.writeFile(inputName,await engine.__fetchFile(file));
  status("Mengonversi video ke 1080p, FPS mengikuti sumber (maksimal 60), maksimal 90 detik...");
  const code=await engine.exec(["-i",inputName,"-t","90","-vf","scale=1920:1080:force_original_aspect_ratio=decrease:flags=fast_bilinear,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,fps=min(60\\,source_fps),format=yuv420p","-c:v","libx264","-preset","ultrafast","-crf","20","-c:a","aac","-b:a","160k","-movflags","+faststart",outputName]);
  if(code!==0)throw new Error("FFmpeg tidak berhasil mengolah file ini. Coba video yang lebih kecil atau MP4.");
  const data=await engine.readFile(outputName);
  finish(new Blob([data],{type:"video/mp4"}),outputName);
 }catch(err){progress(0,"Gagal: "+(err&&err.message?err.message:"mesin video tidak dapat dimuat."));toast(err&&err.message?err.message:"Video gagal diproses.");}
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

window.addEventListener("beforeunload",()=>{if(ffmpegWorkerBlobURL)URL.revokeObjectURL(ffmpegWorkerBlobURL);});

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
