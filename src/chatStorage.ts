import AsyncStorage from "@react-native-async-storage/async-storage";
import { validateChat, ChatMessage } from "./chatLogic";
const KEY = "fridgechef.chat.v1";
export async function loadChat(): Promise<ChatMessage[]> {
  const text = await AsyncStorage.getItem(KEY);
  return text ? validateChat(JSON.parse(text)) : [];
}
export async function saveChat(messages: ChatMessage[]) {
  await AsyncStorage.setItem(KEY, JSON.stringify(validateChat(messages)));
}
export async function clearChat() {
  await AsyncStorage.removeItem(KEY);
}
