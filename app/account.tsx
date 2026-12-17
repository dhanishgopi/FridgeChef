import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  ImageBackground,
  StyleSheet,
  ActivityIndicator,
  Alert,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { cloud } from "../src/cloud";
import { accountCredentials } from "../src/accountLogic";

export default function Account() {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const [mode, setMode] = useState<"login" | "create">("login"),
    [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [visible, setVisible] = useState(false);
  const [signedIn, setSignedIn] = useState<string | null>(null),
    [loading, setLoading] = useState(!!cloud),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState("");
  const mounted = useRef(true),
    locked = useRef(false);
  useEffect(() => {
    mounted.current = true;
    if (!cloud)
      return () => {
        mounted.current = false;
      };
    let eventReceived = false;
    const subscription = cloud.auth.onAuthStateChange((_event, session) => {
      eventReceived = true;
      if (mounted.current) {
        setSignedIn(session?.user.email || session?.user.id || null);
        setLoading(false);
        setPassword("");
      }
    });
    void cloud.auth
      .getSession()
      .then(({ data, error }) => {
        if (mounted.current && !eventReceived) {
          if (error) setError(error.message);
          setSignedIn(
            data.session?.user.email || data.session?.user.id || null,
          );
          setLoading(false);
        }
      })
      .catch(() => {
        if (mounted.current) {
          setError("Could not read your session. Please try again.");
          setLoading(false);
        }
      });
    return () => {
      mounted.current = false;
      subscription.data.subscription.unsubscribe();
    };
  }, []);
  async function submit() {
    if (!cloud || locked.current) return;
    setError("");
    setNotice("");
    let credentials;
    try {
      credentials = accountCredentials(email, password, mode === "create");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return;
    }
    locked.current = true;
    setBusy(true);
    try {
      const result =
        mode === "create"
          ? await cloud.auth.signUp(credentials)
          : await cloud.auth.signInWithPassword(credentials);
      if (result.error) throw result.error;
      if (mounted.current) {
        setPassword("");
        if (result.data.session)
          setSignedIn(
            result.data.session.user.email || result.data.session.user.id,
          );
        else
          setNotice(
            "Check your email for account confirmation if required. You can continue offline while waiting.",
          );
      }
    } catch (e) {
      if (mounted.current)
        setError(
          e instanceof Error
            ? e.message
            : "Could not connect. Check your internet connection and try again.",
        );
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  function leave() {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }
  async function signOut() {
    if (!cloud || locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await cloud.auth.signOut();
      if (result.error) throw result.error;
      if (mounted.current) setSignedIn(null);
    } catch (e) {
      if (mounted.current) setError(String(e));
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <ImageBackground
      source={require("../assets/kitchen.png")}
      style={s.root}
      resizeMode="cover"
    >
      <View
        pointerEvents="none"
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: "rgba(12,23,16,0.82)" },
        ]}
      />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            s.content,
            { paddingTop: insets.top + (landscape ? 8 : 24), paddingBottom: insets.bottom + 28,
              paddingLeft: 20 + insets.left, paddingRight: 20 + insets.right,
              maxWidth: landscape ? 760 : undefined, width: "100%", alignSelf: "center" },
          ]}
        >
          <TouchableOpacity
            onPress={leave}
            accessibilityRole="button"
            disabled={busy}
            style={{ alignSelf: "flex-start", paddingVertical: 10 }}
          >
            <Text style={s.back}>‹ Back to FridgeChef</Text>
          </TouchableOpacity>
          <Text style={s.brand}>FridgeChef</Text>
          <Text style={s.tagline}>A little planning. Less food waste.</Text>
          <View style={s.card}>
            <Text style={s.title}>
              {signedIn
                ? "Your account"
                : mode === "login"
                  ? "Welcome back"
                  : "Create an account"}
            </Text>
            <Text style={s.description}>
              {signedIn
                ? "Your identity is connected. Food and chat remain stored on this phone."
                : "Optional sign-in for your FridgeChef account. You can always continue using the app offline."}
            </Text>
            {loading ? (
              <ActivityIndicator
                color="#286b52"
                style={{ marginVertical: 24 }}
              />
            ) : signedIn ? (
              <>
                <Text style={s.label}>Signed in as</Text>
                <Text selectable style={s.identity}>
                  {signedIn}
                </Text>
                <Text style={s.description}>
                  Signing in does not automatically upload or synchronise your
                  fridge. Signing out keeps local food and chat data on this
                  phone.
                </Text>
                <TouchableOpacity
                  disabled={busy}
                  style={s.primary}
                  onPress={leave}
                >
                  <Text style={s.primaryText}>Open my fridge</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  disabled={busy}
                  style={s.secondary}
                  onPress={() =>
                    Alert.alert(
                      "Sign out?",
                      "Local foods and chat will remain on this device.",
                      [
                        { text: "Cancel", style: "cancel" },
                        { text: "Sign out", onPress: () => void signOut() },
                      ],
                    )
                  }
                >
                  <Text style={s.secondaryText}>Sign out</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                {!cloud && (
                  <View style={s.status}>
                    <Text style={s.statusTitle}>
                      Online sign-in is not connected yet
                    </Text>
                    <Text style={s.statusText}>
                      This app has no Supabase project configured. Email
                      accounts cannot be created or verified until the service
                      is connected. Offline features are ready to use.
                    </Text>
                  </View>
                )}
                <Text style={s.label}>Email address</Text>
                <TextInput
            disableFullscreenUI
                  accessibilityLabel="Email address"
                  style={[s.input, !cloud && s.disabled]}
                  value={email}
                  onChangeText={setEmail}
                  editable={!!cloud && !busy}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                  autoComplete="email"
                  placeholder="you@example.com"
                  placeholderTextColor="#687868"
                />
                <Text style={s.label}>Password</Text>
                <View style={[s.passwordRow, !cloud && s.disabled]}>
                  <TextInput
            disableFullscreenUI
                    accessibilityLabel="Password"
                    style={s.password}
                    value={password}
                    onChangeText={setPassword}
                    editable={!!cloud && !busy}
                    secureTextEntry={!visible}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete={
                      mode === "create" ? "new-password" : "current-password"
                    }
                    placeholder={
                      mode === "create"
                        ? "At least 8 characters"
                        : "Enter your password"
                    }
                    placeholderTextColor="#687868"
                  />
                  <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel={
                      visible ? "Hide password" : "Show password"
                    }
                    onPress={() => setVisible((v) => !v)}
                    disabled={!cloud || busy}
                    style={{ padding: 12 }}
                  >
                    <Text style={s.secondaryText}>
                      {visible ? "Hide" : "Show"}
                    </Text>
                  </TouchableOpacity>
                </View>
                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={!cloud || busy}
                  style={[s.primary, (!cloud || busy) && { opacity: 0.48 }]}
                  onPress={() => void submit()}
                >
                  {busy ? (
                    <ActivityIndicator color="white" />
                  ) : (
                    <Text style={s.primaryText}>
                      {mode === "login" ? "Sign in" : "Create account"}
                    </Text>
                  )}
                </TouchableOpacity>
                <TouchableOpacity
                  disabled={busy}
                  style={{ paddingVertical: 12, alignItems: "center" }}
                  onPress={() => {
                    setMode(mode === "login" ? "create" : "login");
                    setPassword("");
                    setError("");
                    setNotice("");
                  }}
                >
                  <Text style={s.secondaryText}>
                    {mode === "login"
                      ? "New here? Create an account"
                      : "Already registered? Sign in"}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  accessibilityRole="button"
                  disabled={busy}
                  style={s.secondary}
                  onPress={leave}
                >
                  <Text style={s.secondaryText}>
                    Continue offline without an account
                  </Text>
                </TouchableOpacity>
              </>
            )}
            {!!error && (
              <Text accessibilityRole="alert" style={s.error}>
                {error}
              </Text>
            )}
            {!!notice && <Text style={s.notice}>{notice}</Text>}
          </View>
          <Text style={s.footer}>
            Offline inventory, recipes, label reading and chat do not require an
            account. Internet is needed for online account access and barcode
            product lookup.
          </Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </ImageBackground>
  );
}
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#19251e" },
  content: {
    paddingHorizontal: 22,
    width: "100%",
    maxWidth: 600,
    alignSelf: "center",
  },
  back: { color: "#d5e6c0", fontWeight: "700", fontSize: 14 },
  brand: { fontSize: 38, fontWeight: "900", color: "#f4f0df", marginTop: 18 },
  tagline: { fontSize: 14, color: "#d0ddc5", marginTop: 7, marginBottom: 28 },
  card: { padding: 22, borderRadius: 26, backgroundColor: "#f4f6ef" },
  title: {
    fontSize: 29,
    fontWeight: "800",
    color: "#193b29",
    marginBottom: 10,
  },
  description: {
    fontSize: 14,
    color: "#50624c",
    lineHeight: 22,
    marginBottom: 16,
  },
  label: {
    fontSize: 14,
    fontWeight: "800",
    color: "#294b35",
    marginBottom: 8,
    marginTop: 12,
  },
  input: {
    minHeight: 54,
    borderWidth: 1,
    borderColor: "#bac9b2",
    borderRadius: 14,
    padding: 14,
    color: "#193b29",
    fontSize: 16,
    backgroundColor: "white",
  },
  passwordRow: {
    flexDirection: "row",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#bac9b2",
    borderRadius: 14,
    backgroundColor: "white",
    minHeight: 54,
  },
  password: { flex: 1, padding: 14, color: "#193b29", fontSize: 16 },
  primary: {
    backgroundColor: "#286b52",
    borderRadius: 15,
    minHeight: 54,
    justifyContent: "center",
    alignItems: "center",
    padding: 14,
    marginTop: 22,
  },
  primaryText: { color: "white", fontSize: 16, fontWeight: "800" },
  secondary: {
    borderRadius: 15,
    borderWidth: 1,
    borderColor: "#829a75",
    padding: 14,
    minHeight: 52,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryText: { color: "#285039", fontSize: 14, fontWeight: "800" },
  disabled: { backgroundColor: "#e5e9df" },
  status: {
    backgroundColor: "#e0eacc",
    padding: 15,
    borderRadius: 14,
    marginBottom: 14,
  },
  statusTitle: {
    color: "#35562c",
    fontWeight: "800",
    fontSize: 15,
    marginBottom: 8,
  },
  statusText: { color: "#46583c", fontSize: 13, lineHeight: 20 },
  error: { color: "#a43e31", lineHeight: 21, marginTop: 16 },
  notice: { color: "#286b52", lineHeight: 21, marginTop: 16 },
  identity: {
    fontSize: 18,
    fontWeight: "700",
    color: "#193b29",
    marginBottom: 18,
  },
  footer: { color: "#c6d6ba", fontSize: 12, lineHeight: 19, marginTop: 20 },
});
