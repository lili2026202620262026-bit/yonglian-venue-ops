'use strict';

// Originals stay on the device. Only a stripped, resized JPEG enters a draft.
async function resizePhoto(file) {
  const source=URL.createObjectURL(file);
  try {
    const img=new Image();
    img.src=source;
    try {await img.decode();} catch {throw new Error('无法打开图片，请改用 JPG 或 PNG 照片');}
    const canvas=document.createElement('canvas');
    const ctx=canvas.getContext('2d',{alpha:false});
    for (const edge of [1440,1080,860]) {
      const scale=Math.min(edge/Math.max(img.naturalWidth,img.naturalHeight),1);
      canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
      canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
      ctx.fillStyle='white';
      ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(img,0,0,canvas.width,canvas.height);
      const url=canvas.toDataURL('image/jpeg',.82);
      if (url.startsWith('data:image/jpeg;') && url.length<1_300_000) return url;
    }
    throw new Error('图片过大，请换一张照片');
  } finally { URL.revokeObjectURL(source); }
}
function photoInput(kind) {
  const name={fault:'故障照片（选填）',done:'完工照片',stock:'到货照片'}[kind];
  return `<div class="form-row photo-input">
    <div class="between"><b>${name}</b>${window.YL_DEMO?btn('使用演示图',action('sample',kind),'link'):''}</div>
    <div id="preview">${photoPreview()}</div>
    <div class="pickers">
      <label>${icon('camera',19)}拍照<input type="file" accept="image/*" capture="environment" aria-label="现场拍照"></label>
      <label>${icon('album',19)}相册<input type="file" accept="image/*" aria-label="从相册选择"></label>
    </div></div>`;
}
function photoPreview() {
  const {photo,sample}=route();
  if (!photo) return '';
  return `<div class="preview"><button type="button" ${action('zoom')}><img src="${photo}" alt="已选照片"></button>
    <span>${sample?'演示图':'已选照片'}</span>${btn('移除',action('removePhoto'),'remove')}</div>`;
}
async function setPhoto(file,sample=false) {
  const r=route();
  if (sample) {
    const res=await fetch('/mobile/samples/'+file+'.jpg');
    if (!res.ok) throw new Error('暂时无法获取演示图，请选择相册');
    file=await res.blob();
  }
  r.photo=file ? await resizePhoto(file):'';
  r.sample=sample;
  if (route()===r) $('#preview').innerHTML=photoPreview();
}
function photoLink(id,label) {
  if (!id) return '';
  return `<button class="photo" type="button" ${action('zoom')} disabled><img alt="${esc(label)}" data-photo="${id}"><span>${esc(label)}</span></button>`;
}

// Never put the bearer token in an image URL. Keep a small, session-only blob cache.
const imageCache=new Map();
function releaseImages() {
  imageCache.forEach(url=>URL.revokeObjectURL(url));
  imageCache.clear();
}
async function loadPhoto(img) {
  const id=img.dataset.photo, auth=token;
  try {
    if (!imageCache.has(id)) {
      const res=await fetch('/api/photos/'+id,{headers:{Authorization:'Bearer '+auth}});
      if (!res.ok) throw new Error();
      const data=await res.blob();
      if (!img.isConnected || token!==auth) return;
      if (imageCache.size>=15) {
        const first=imageCache.keys().next().value;
        URL.revokeObjectURL(imageCache.get(first));
        imageCache.delete(first);
      }
      imageCache.set(id,URL.createObjectURL(data));
    }
    img.src=imageCache.get(id);
    img.parentElement.disabled=false;
  } catch { img.alt='暂无预览'; }
}
function zoomPhoto(source) {
  if (!source || $('#zoom')) return;
  const overlay=document.createElement('button');
  overlay.id='zoom';
  overlay.setAttribute('aria-label','关闭照片');
  const image=document.createElement('img');
  image.src=source;
  overlay.append(image);
  overlay.onclick=()=>overlay.remove();
  document.body.append(overlay);
}
