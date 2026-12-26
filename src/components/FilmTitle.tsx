import React,{useState} from 'react';
export function FilmTitle({title,url}:{title:string;url?:string}){
  const [failed,setFailed]=useState('');
  return url && failed!==url?<img className="film-logo" alt={title} src={url} onError={()=>setFailed(url)}/>:<>{title}</>;
}
