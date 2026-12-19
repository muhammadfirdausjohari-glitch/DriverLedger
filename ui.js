import * as C from './calc.js';
const $ = s => document.querySelector(s);
let returnFocus=null;
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const fmtDate = d => esc(C.fmtDate(d));
export const heading = (title, sub='') => `<header class="pagehead"><div>${sub ? `<p class="eyebrow">${sub}</p>` : ''}<h1>${title}</h1></div><button type="button" class="iconbtn" data-act="nav" data-v="settings" aria-label="Settings" title="Settings">⚙</button></header>`;
export const tabs = (act, key, values) => `<div class="segmented">${values.map(([k,l]) => `<button type="button" data-act="${act}" data-t="${k}" aria-pressed="${key===k}" class="${key===k?'on':''}">${l}</button>`).join('')}</div>`;
export const optional = (title, body, opened=false) => `<details class="optional full" ${opened?'open':''}><summary>${title}</summary><div class="formgrid">${body}</div></details>`;
export const tile = (l, v, sub) => `<div class="tile"><span class="mut">${l}</span><b>${v}</b>${sub ? `<span class="sub">${sub}</span>` : ''}</div>`;
export const perKm = v => v == null ? '–' : C.fmtRM(Math.round(v)) + '/km';
export const perHr = v => v == null ? '–' : C.fmtRM(Math.round(v)) + '/h';
export const sen = v => v ? v / 100 : '';
export const fld = (n, l, v, mode = 'decimal', type = 'text', cls = '') => `<label class="${cls}">${l}<input name="${n}" type="${type}" inputmode="${mode}" value="${esc(v ?? '')}"></label>`;
export const selF = (n, l, v, opts, cls = '') => `<label class="${cls}">${l}<select name="${n}">${opts.map(([k, t]) => `<option value="${esc(k)}" ${v === k ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
export const actions = (save, id, del, label) => `<div class="err full" id="err"></div><button class="btn full" type="submit" data-act="${save}" data-id="${esc(id || '')}">${label}</button>${id ? `<button class="btn danger full" type="button" data-act="${del}" data-id="${esc(id)}">Delete</button>` : ''}<button class="btn alt full" type="button" data-act="close">Cancel</button>`;
export const line = (l, v, cls = '') => `<div class="item" style="min-height:44px"><span>${l}</span><b class="${cls}">${v}</b></div>`;
export const neg = v => C.fmtRM(-v);
export function sheet(title, inner) {
  if($('#sheet')) return;
  const el=document.createElement('div'); el.id='sheet'; el.setAttribute('role','dialog'); el.setAttribute('aria-modal','true'); el.setAttribute('aria-labelledby','sheet-title');
  el.innerHTML=`<div class="in"><header class="sheethead"><h1 id="sheet-title">${esc(title)}</h1><button type="button" class="iconbtn" data-act="close" aria-label="Close">×</button></header>${inner}</div>`;
  returnFocus=document.activeElement;document.body.appendChild(el);
  for(const id of ['#main','#nav']){const region=$(id);if(region)region.inert=true;}
  document.body.classList?.add('modal-open');
  el.querySelector('.in').tabIndex=-1; el.querySelector('.in').focus({preventScroll:true});
}

export function closeSheet(){
  $('#sheet')?.remove();
  for(const id of ['#main','#nav']){const region=$(id);if(region)region.inert=false;}
  document.body.classList?.remove('modal-open');
  returnFocus?.focus?.({preventScroll:true});returnFocus=null;
}
