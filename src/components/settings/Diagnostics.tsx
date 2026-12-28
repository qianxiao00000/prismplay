import React,{useEffect,useState} from 'react';
import {useApp} from '@/context/AppContext';

export function Diagnostics(){
  const {showToast}=useApp();
  const [local,setLocal]=useState<string[][]>([]);
  const [network,setNetwork]=useState<string[][]>([]);
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    void window.prismApi?.app.runtimeReport().then(rows=>setLocal(rows||[])).catch(()=>setLocal([['运行环境','读取失败']]));
  },[]);
  const check=async()=>{
    setBusy(true);
    try{
      const rows=await window.prismApi!.app.diagnose();
      setNetwork(rows.map(r=>[r.name,r.status,r.ms+' ms',r.route==='DIRECT'?'直连':r.route==='未知'?'未知':'代理']));
    }catch{showToast('网络检测失败，请稍后重试','warning')}
    finally{setBusy(false)}
  };
  const copy=async()=>{
    try{
      await navigator.clipboard.writeText([...local,...network].map(row=>row.join(' · ')).join('\n'));
      showToast('诊断摘要已复制','success');
    }catch{showToast('无法写入剪贴板，请手动复制','warning')}
  };
  return <section className="cinema-card p-5 rounded-2xl space-y-4">
    <div className="flex justify-between items-center gap-3"><h2>本机环境</h2>
      <button className="settings-action" disabled={!local.length} onClick={copy}>复制诊断摘要</button></div>
    <p className="settings-note">检查组件文件和数据盘空间。摘要不含账号、密钥、代理地址和影片路径。</p>
    <dl className="runtime-list">{local.map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
    <div className="flex justify-between items-center gap-3"><h2>网络服务</h2>
      <button className="settings-action" disabled={busy} onClick={check}>{busy?'检测中…':'检测连接'}</button></div>
    <p className="settings-note">手动测试搜索、海报与更新服务的连通性。</p>
    <div aria-live="polite">{network.map(row=><div key={row[0]} className="network-check">{row.map((cell,i)=><span key={i}>{cell}</span>)}</div>)}</div>
  </section>
}
