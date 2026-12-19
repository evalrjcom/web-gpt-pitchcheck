// Explicit, local-only project retention. IndexedDB keeps blobs out of localStorage.
const DB='pitchcheck-projects';
function open(){
  return new Promise((resolve,reject)=>{if(!globalThis.indexedDB){reject(Error('Local project storage is unavailable.'));return}
    const req=indexedDB.open(DB,1);req.onupgradeneeded=()=>req.result.createObjectStore('sessions',{keyPath:'id'});req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error)});
}
async function transaction(mode,fn){
  const db=await open();try{return await new Promise((resolve,reject)=>{const tx=db.transaction('sessions',mode);let result;const request=fn(tx.objectStore('sessions'));request.onsuccess=()=>{result=request.result};tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Storage transaction aborted'))})}finally{db.close()}
}
export const saveProject=project=>transaction('readwrite',s=>s.put(project));
export const listProjects=()=>transaction('readonly',s=>s.getAll());
export const deleteProject=id=>transaction('readwrite',s=>s.delete(id));
