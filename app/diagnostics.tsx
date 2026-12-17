import React, {useState} from "react";
import {View, Text, Button, ScrollView} from "react-native";
import {router} from "expo-router";
import {prepareOfflineAI, testOfflineLabelReader} from "../src/ai";

export default function Diagnostics() {
  const [result,setResult]=useState("These checks run entirely on this phone.");
  const [busy,setBusy]=useState(false);
  async function check(label:boolean) {
    setBusy(true);
    setResult(label?"Reading the bundled test label…":"Loading the bundled recipe model…");
    try {
      if(label){
        const value=await testOfflineLabelReader();
        const passed=value.name==="Tomato Pasta Sauce"&&value.expires==="2026-12-12";
        setResult((passed?"Label check passed\n":"Review label output\n")+JSON.stringify(value,null,2));
      } else {
        await prepareOfflineAI();
        setResult("Recipe model loaded and released successfully on this phone.");
      }
    } catch(e){setResult(String(e))}
    finally{setBusy(false)}
  }
  return <ScrollView contentContainerStyle={{padding:24,paddingTop:60,gap:24}}>
    <Text style={{fontSize:26,fontWeight:"bold"}}>On-device checks</Text>
    <Text selectable style={{fontSize:16,lineHeight:24}}>{result}</Text>
    <Button title="Check recipe model" disabled={busy} onPress={()=>check(false)}/>
    <Button title="Check label reader" disabled={busy} onPress={()=>check(true)}/>
    <Button title="Back to fridge" onPress={()=>router.back()}/>
  </ScrollView>;
}
