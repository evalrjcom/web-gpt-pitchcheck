// Local-only projects: metadata index avoids loading every audio blob in History.
const DB='pitchcheck-projects';
const metadata=p=>({id:p.id,title:p.title,date:p.date});
function open(){
 return new Promise((resolve,reject)=>{if(!globalThis.indexedDB){reject(Error('Local project storage is unavailable.'));return}
  const req=indexedDB.open(DB,2);
  req.onupgradeneeded=()=>{
   const db=req.result,tx=req.transaction;
   if(!db.objectStoreNames.contains('sessions'))db.createObjectStore('sessions',{keyPath:'id'});
   if(!db.objectStoreNames.contains('metadata')){
    const index=db.createObjectStore('metadata',{keyPath:'id'}),cursor=tx.objectStore('sessions').openCursor();
    cursor.onsuccess=()=>{const c=cursor.result;if(c){index.put(metadata(c.value));c.continue()}};
   }
  };
  req.onsuccess=()=>{req.result.onversionchange=()=>req.result.close();resolve(req.result)};
  req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('Close other PitchCheck tabs to upgrade project storage.'));
 });
}
async function transaction(stores,mode,fn){
 const db=await open();try{return await new Promise((resolve,reject)=>{const tx=db.transaction(stores,mode);let result;const request=fn(tx);request.onsuccess=()=>{result=request.result};tx.oncomplete=()=>resolve(result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Storage transaction aborted'))})}finally{db.close()}
}
export const saveProject=p=>transaction(['sessions','metadata'],'readwrite',tx=>{tx.objectStore('metadata').put(metadata(p));return tx.objectStore('sessions').put(p)});
export const listProjects=()=>transaction(['metadata'],'readonly',tx=>tx.objectStore('metadata').getAll());
export const getProject=id=>transaction(['sessions'],'readonly',tx=>tx.objectStore('sessions').get(id));
export const deleteProject=id=>transaction(['sessions','metadata'],'readwrite',tx=>{tx.objectStore('metadata').delete(id);return tx.objectStore('sessions').delete(id)});
