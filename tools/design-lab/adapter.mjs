// Lab-only adapter. Never write modified modules into apps/web.
export function adaptWorks(source, rig) {
  function replace(from,to){if(!source.includes(from))throw new Error('Design Lab fixture anchor missing: '+from);source=source.replace(from,to);}
  const start=rig.indexOf('const fakeLoadWork = '),end=rig.indexOf('\n\nconst ep = ',start);
  if(start<0||end<0)throw Error('QA fakeLoadWork missing');
  // Use the QA fixture verbatim; the module is trusted repository code at this checkout.
  const code=rig.slice(start,end);
  const fake=Function(code+';return fakeLoadWork;')();
  replace('export const available = () => engine.isAvailable();','export const available = () => true;');
  replace('export async function loadWork(',fake(90));
  replace('export async function browse(', 'export async function browse(args = {}) { return globalThis.__labBrowse(args); }\nasync function __realBrowse(');
  replace('export async function browseLive(', 'export async function browseLive(args = {}, onUpdate = () => {}) { const result=globalThis.__labBrowse(args);onUpdate(result);return result; }\nasync function __realBrowseLive(');
  return source;
}
