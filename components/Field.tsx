import React from "react";
import { Text, TextInput, TextInputProps, View } from "react-native";
export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ marginVertical: 8 }}>
      <Text style={{ color: "#dce7cf", fontWeight: "700", marginBottom: 8 }}>
        {label}
      </Text>
      <TextInput
        disableFullscreenUI
        {...props}
        placeholderTextColor="#6b786d"
        style={[
          {
            backgroundColor: "#f8faf4",
            color: "#173b2b",
            borderRadius: 14,
            padding: 14,
            fontSize: 16,
            minHeight: 50,
          },
          props.style,
        ]}
      />
    </View>
  );
}
