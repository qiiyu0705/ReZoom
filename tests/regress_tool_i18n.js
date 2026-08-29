// 回归：工具 message 双语化（Bug：英文界面下工具日志仍有中文）
// 覆盖：L() 辅助函数；英文模式下核心工具 message 返回英文；中文模式保持中文
const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

const html = fs.readFileSync(path.join(__dirname, '..', 'build', 'ReZoom.html'), 'utf-8');
function makeCtx() { return new Proxy({}, { get(t,p){ if(p==='measureText') return ()=>({width:0}); if(p==='canvas') return {width:0,height:0}; return ()=>{}; }, set(){ return true; } }); }
const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://localhost/', beforeParse(w){ w.HTMLCanvasElement.prototype.getContext=()=>makeCtx(); w.requestAnimationFrame=()=>0; w.cancelAnimationFrame=()=>{}; w.ResizeObserver=class{observe(){}unobserve(){}disconnect(){}}; } });
const w = dom.window;
let pass=0, fail=0;
function check(name, cond){ if(cond){ console.log('  PASS '+name); pass++; } else { console.log('  FAIL '+name); fail++; } }
function readFasta(p){ const t=fs.readFileSync(p,'utf-8'); return t.split(/\r?\n/).filter(l=>l&&!l.startsWith('>')).join('').replace(/\s/g,'').toUpperCase(); }
const D=path.join(__dirname,'..','sample_data');
const P1=readFasta(path.join(D,'LH1.fasta')), P2=readFasta(path.join(D,'LH2.fasta'));

setTimeout(async ()=>{
  const TR=w.eval('TOOL_REGISTRY');
  check('L() 双语辅助函数已定义', w.eval('typeof L') === 'function');

  // 切英文模式（i18nInit 才会从 localStorage 读语言；applyI18n 只负责应用）
  w.localStorage.setItem('proteinviz-lang', 'en');
  w.eval('i18nInit()');

  console.log('\n[en] 英文模式下工具 message');
  // 空画布下用 getCanvasState（无前置）
  {
    const r = await TR['getCanvasState'].execute({});
    check('getCanvasState message 为英文', !!r.message && /protein\(s\)/.test(r.message), r.message);
    check('getCanvasState message 无中文', !/[\u4e00-\u9fff]/.test(r.message), r.message);
  }
  // 加载 2 条并对齐，测查询工具
  w.addProtein({accession:'Q02809',name:'PLOD1',sequence:P1});
  w.addProtein({accession:'O00469',name:'PLOD2',sequence:P2});
  try{ w.autoAlignSequences(); }catch(e){ console.error('align:',e.message); }
  await new Promise(r=>setTimeout(r,600));
  {
    const r = await TR['getConservationScore'].execute({start:686,end:688});
    check('getConservationScore message 为英文', !!r.message && /Per-column conservation/.test(r.message), (r.message||'').slice(0,80));
    check('getConservationScore message 无中文', !/[\u4e00-\u9fff]/.test(r.message||''), (r.message||'').slice(0,80));
  }
  {
    const r = await TR['getResidueContext'].execute({target:'Q02809',pos:656});
    check('getResidueContext message 为英文', !!r.message && /pos 656/.test(r.message), (r.message||'').slice(0,80));
    check('getResidueContext message 无中文', !/[\u4e00-\u9fff]/.test(r.message||''), (r.message||'').slice(0,80));
  }
  {
    const r = await TR['getFeaturesInRange'].execute({target:'Q02809',start:1,end:100});
    check('getFeaturesInRange message 为英文', !!r.message && /feature\(s\)/.test(r.message), (r.message||'').slice(0,80));
    check('getFeaturesInRange message 无中文', !/[\u4e00-\u9fff]/.test(r.message||''), (r.message||'').slice(0,80));
  }
  {
    const r = await TR['getSequenceWindow'].execute({target:'Q02809',start:1,end:50});
    check('getSequenceWindow message 为英文', !!r.message && /sequence window/.test(r.message), (r.message||'').slice(0,80));
    check('getSequenceWindow message 无中文', !/[\u4e00-\u9fff]/.test(r.message||''), (r.message||'').slice(0,80));
  }

  console.log('\n[zh] 中文模式恢复中文');
  w.localStorage.setItem('proteinviz-lang', 'zh');
  w.eval('i18nInit()');
  {
    const r = await TR['getConservationScore'].execute({start:686,end:688});
    check('中文模式 message 恢复中文', !!r.message && /比对列 686-688/.test(r.message), (r.message||'').slice(0,80));
  }

  console.log('\n[guard] AI 执行中禁止切换语言 + 特征统计面板双语');
  // 特征统计面板文案用 i18n 键（不再硬编码中文）
  check('特征统计面板 "序列:" 已 i18n 化', html.indexOf("t('stats.sequence')") >= 0);
  check('特征统计面板 "特征:" 已 i18n 化', html.indexOf("t('stats.features')") >= 0);
  check('特征类型隐藏 toast 已 i18n 化', html.indexOf('toast.featureTypesHidden') >= 0);
  // toggleLanguage 有 AI 执行守卫
  check('toggleLanguage 有 AI 执行中守卫', html.indexOf("typeof currentAIController !== 'undefined' && currentAIController") >= 0);
  check('守卫提示 toast.langBusy', html.indexOf('toast.langBusy') >= 0);
  // 守卫在语言翻转之前（拦截而非绕过）
  const src = html;
  const guardIdx = src.indexOf("typeof currentAIController !== 'undefined' && currentAIController");
  const flipIdx = src.indexOf("_i18nLang = (_i18nLang === 'zh') ? 'en' : 'zh'");
  check('守卫位于语言翻转之前（执行中直接拦截）', guardIdx >= 0 && flipIdx > guardIdx);

  console.log('\n工具 message 双语化回归完成： PASS='+pass+' FAIL='+fail);
  process.exit(fail?1:0);
}, 300);
