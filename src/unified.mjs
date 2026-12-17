import { parseDbml, renderDiagram, edgeLabelKey } from './canvas.cjs';
import { TFile } from 'obsidian';
import { MAX_SOURCE, parseDiagram } from './diagram-model.mjs';
import { endAt } from './layout-save.mjs';

// Preserve comments, survey markers and legacy relationship hints while using
// the compiler for inline refs, schema-qualified names and compact definitions.
export function layoutModel(source, data, saved = new Map()) {
  const model = parseDbml(source);
  if (!data?.ok) return model;
  const names = new Map(data.tables.map(t=>[t.id,t.schema==='public'?t.name:t.schema+'.'+t.name]));
  const groups = new Map(model.groups.map(g=>[g.name,{...g,tables:[]}]));
  // A compiler TableGroup (also one written with [color: …], which the comment-aware parser
  // skips) decides membership; its color, if any, is the group color.
  const colors = data.colors ?? {tables:new Map(), groups:[]};
  const groupOf = new Map(), groupColor = new Map();
  for (const g of colors.groups) {
    for (const id of g.tables) groupOf.set(id, g.name);
    if (g.color) groupColor.set(g.name, g.color);
  }
  const tables = data.tables.map(t=>{
    const name = names.get(t.id);
    const old = model.tableByName.get(name) ?? model.tableByName.get(t.schema+'.'+t.name);
    const group = groupOf.get(t.id) ?? old?.group ?? '(ungrouped)';
    if (!groups.has(group)) groups.set(group,{name:group,tables:[]});
    if (groupColor.has(group)) groups.get(group).color = groupColor.get(group);
    groups.get(group).tables.push(name);
    if (saved.has(t.id)) model.positions.set(name,saved.get(t.id));
    const meta = new Map(old?.columns.map(c=>[c.name,c]));
    const columns = t.fields.map(f=>({...meta.get(f.name),name:f.name,type:f.type,pk:f.primary,fk:false}));
    return {id:t.id,name,group,columns,note:old?.note ?? '',headerColor:colors.tables.get(t.id) ?? null};
  });
  const tableByName = new Map(tables.map(t=>[t.name,t]));
  const key = (a,ac,b,bc)=>JSON.stringify([a,ac,b,bc]);
  const metadata = new Map(model.refs.map(r=>[key(r.fromTable,r.fromCols,r.toTable,r.toCols),r]));
  const refs = data.links.map(link=>{
    let [a,b]=link.endpoints;
    if (b.multiplicity==='*' && a.multiplicity!=='*') [a,b]=[b,a];
    const fromTable=names.get(a.table), toTable=names.get(b.table);
    const old=metadata.get(key(fromTable,a.fields,toTable,b.fields))
      ?? metadata.get(key(toTable,b.fields,fromTable,a.fields));
    const oneToOne = a.multiplicity==='1' && b.multiplicity==='1';
    const ref = old && oneToOne ? old : {...old,name:link.name,fromTable,toTable,
      fromCols:a.fields,fromCol:a.fields[0],toCols:b.fields,toCol:b.fields[0],
      oneToOne,directionKnown:!oneToOne,kind:old?.kind ?? 'DECLARED'};
    for (const c of tableByName.get(ref.fromTable).columns) if (ref.fromCols.includes(c.name)) c.fk=true;
    return ref;
  });
  return {...model,tables,tableByName,groups:[...groups.values()].filter(g=>g.tables.length),refs};
}

export function showDiagram(host,source,app,title,model=parseDiagram(source)) {
  return renderDiagram(host,layoutModel(source,model),{source,app,title});
}

export function previewRoutes(layout, savedRoutes) {
  const ways = new Map(), sides = new Map();
  if (!savedRoutes || typeof savedRoutes.get !== 'function') return { ways, sides };
  layout.refs.forEach((ref,index) => {
    const route = savedRoutes.get(edgeLabelKey(ref));
    if (!route || !Array.isArray(route.ends) || route.ends.length !== 2) return;
    const current = [ref.fromTable,ref.toTable].map(table => ({table,...layout.positions.get(table)}));
    if (!route.ends.every((end,i) => end.table === current[i].table && endAt(end,current[i]))) return;
    ways.set(`edge:${index}`,route.points.map(([x,y])=>({x,y})));
    sides.set(`edge:${index}`,route.sides);
  });
  return { ways, sides };
}

// Markdown does not rely on native ![[file.dbml]] transclusion, for which
// Obsidian has no published custom embed registration. A linked fence is
// exactly one "file:" line with an exact vault-relative .dbml path.
function fenceFile(source) {
  if (typeof source !== 'string' || source.length > MAX_SOURCE) return undefined;
  const candidate = source.trim();
  if (!/^file[\t ]*:/i.test(candidate)) return undefined;
  const path = candidate.replace(/^file[\t ]*:[\t ]*/i, '');
  if (path.length > 1024 || !/\.dbml$/i.test(path) || /[\\:%#|?*<>\x00-\x1f\x7f]/.test(path)
    || path.split('/').some(part => !part || part === '.' || part === '..')) return null;
  return path;
}

function sourceButton(container, onOpen) {
  if (!onOpen) return;
  const button = container.createEl('button', {
    text: 'Open source', attr: {type: 'button', title: 'Open the linked DBML file'}
  });
  button.addEventListener('click', onOpen);
}

function markdownNotice(host, title, hint, onOpen) {
  host.empty();
  host.removeAttribute('tabindex');
  host.classList.remove('dbml-shell');
  const status = host.createDiv({cls:'dbml-markdown-notice',attr:{role:'status'}});
  status.createEl('strong',{text:title});
  if (hint) status.createEl('p',{text:hint});
  sourceButton(status,onOpen);
}

function renderMarkdown(host, source, title, readPrefs, onOpen, saved = null) {
  const edit = onOpen ? 'Open source to edit the file.' : 'Edit the dbml block in the note.';
  const model = parseDiagram(source,{locateIssue:true});
  if (!model.ok) {
    const hint = model.reason === 'invalid-input'
      ? 'Preview supports DBML text up to 250,000 characters.'
      : 'Check Table and Ref declarations, including each referenced table and column.';
    const location = model.line ? `Near DBML line ${model.line}. ` : '';
    markdownNotice(host, 'DBML preview unavailable', `${location}${hint} ${edit}`, onOpen);
    return;
  }
  if (model.tables.length > 500 || model.links.length > 1000) {
    markdownNotice(host, 'DBML preview exceeds its size limit',
      'Preview supports up to 500 tables and 1,000 relationships. '+edit, onOpen);
    return;
  }
  if (!model.tables.length) {
    markdownNotice(host, 'No Table blocks found in this DBML.', edit, onOpen);
    return;
  }
  // Strict compile above is the only data authority. Do not pass the app to
  // the Markdown canvas: legacy survey hints must not read auxiliary files.
  const persisted = saved?.damaged === 'this' ? null : saved;
  const layout = layoutModel(source,model,persisted?.positions ?? new Map());
  return renderDiagram(host,layout,{
    source,title,routes:previewRoutes(layout,persisted?.routes),labelPositions:persisted?.labels ?? null,
    markdown:{wheelPan:readPrefs()?.markdownScroll === 'canvas',onOpen}
  });
}

export function registerEmbed(plugin,MarkdownRenderChild) {
  class Diagram extends MarkdownRenderChild {
    constructor(container,source,title) {
      super(container);
      this.source=source;
      this.title=title;
      this.serial=0;
    }
    onload() {
      if (plugin.displayPrefsReady && !plugin.displayPrefsHydrated) {
        const generation=++this.serial;
        return plugin.displayPrefsReady.then(()=>{
          if (generation===this.serial && plugin.enabled) return this.onload();
        });
      }
      const path = fenceFile(this.source);
      const vault = plugin.app.vault;
      const readPrefs = () => plugin.displayPrefs;
      if (path === undefined) {
        try { this.cleanup=renderMarkdown(this.containerEl,this.source,this.title,readPrefs); }
        catch { markdownNotice(this.containerEl,'DBML preview unavailable','Edit the dbml block in the note and try again.'); }
        return;
      }
      if (path === null) {
        markdownNotice(this.containerEl,'Invalid DBML file link',
          'Use one vault-relative .dbml path, for example: file: Schemas/example.dbml');
        return;
      }
      const exactFile = () => {
        const file = vault.getAbstractFileByPath(path);
        return file instanceof TFile && file.path === path && file.extension.toLowerCase() === 'dbml'
          ? file : null;
      };
      const renderLinked = async () => {
        // Turned off: leave the block as it is, even if a vault event still reaches this child.
        if (plugin.enabled === false) return;
        const generation = ++this.serial;
        // Still the latest request for this child, the plugin is on, and the same file is there.
        const current = file => this.serial === generation && plugin.enabled !== false && exactFile() === file;
        this.cleanup?.();
        this.cleanup=undefined;
        let onOpen;
        try {
          const file = exactFile();
          if (!file) {
            markdownNotice(this.containerEl,'Linked DBML file not found',
              'Check the exact .dbml path in this vault, starting from the vault root.');
            return;
          }
          onOpen = () => {
            if (this.serial === generation && exactFile() === file) plugin.openSafely(file);
          };
          if (file.stat?.size > MAX_SOURCE * 4) {
            markdownNotice(this.containerEl,'DBML preview exceeds its size limit',
              'Preview supports DBML text up to 250,000 characters.',onOpen);
            return;
          }
          markdownNotice(this.containerEl,'Loading DBML preview…',undefined,onOpen);
          const source = await vault.cachedRead(file);
          if (!current(file)) return;
          const model=parseDiagram(source);
          let saved=null;
          if (model.ok && plugin.layouts?.attach) {
            let token;
            try {
              token=plugin.layouts.attach(file);
              saved=await token.read(model.tables.map(t=>t.id),true);
            } catch { saved={damaged:'this'}; }
            finally { token?.close(); }
            // The layout read is a second wait: the child may have been unloaded, the file deleted
            // or replaced, or the plugin turned off meanwhile. Then neither render nor warn.
            if (!current(file)) return;
          }
          this.cleanup=renderMarkdown(this.containerEl,source,file.name+' · Read-only',readPrefs,onOpen,saved);
          if (saved?.damaged) this.containerEl.createDiv({cls:'dbml-markdown-notice',attr:{role:'status'}})
            .setText(saved.legacy
              ? 'This diagram’s saved positions are farther than 30,000 px from the canvas origin, which this version can’t show, so it uses the default layout and Save Positions is off for it. The saved positions were left unchanged; see Troubleshooting to restore them.'
              : saved.damaged === 'other'
              ? 'Positions can’t be saved right now because saved layout data for another file is damaged. That data was left unchanged.'
              : 'Saved layout data couldn’t be read, so this diagram uses the default layout. The data was left unchanged.');
        } catch {
          if (this.serial !== generation || plugin.enabled === false) return;
          markdownNotice(this.containerEl,'DBML preview unavailable','Could not read the linked DBML file.',onOpen);
        }
      };
      // Refresh only this path. Register with the child so its subscriptions
      // disappear when Obsidian unloads the block.
      if (typeof this.registerEvent === 'function' && typeof vault.on === 'function') {
        const refresh = file => { if (file.path === path) void renderLinked(); };
        for (const event of ['create','modify','delete']) this.registerEvent(vault.on(event,refresh));
        this.registerEvent(vault.on('rename',(file,oldPath)=>{
          if (file.path === path || oldPath === path) void renderLinked();
        }));
        if (typeof plugin.app.workspace?.on === 'function') this.registerEvent(plugin.app.workspace.on('dbml-layout:layout-saved',changedPath=>{
          if (changedPath === path) void renderLinked();
        }));
      }
      return renderLinked();
    }
    onunload() { ++this.serial; this.cleanup?.(); }
  }
  const draw=(source,el,ctx)=>{
    ctx.addChild(new Diagram(el,source,ctx.sourcePath?.split('/').pop() || 'DBML'));
  };
  // `dbml-layout` is ours alone. The generic `dbml` fence is taken only when no other plugin has it.
  plugin.registerMarkdownCodeBlockProcessor('dbml-layout',draw);
  try { plugin.registerMarkdownCodeBlockProcessor('dbml',draw); }
  catch { /* another plugin renders ```dbml; leave it there */ }
}
