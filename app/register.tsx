import { useState } from "react";// ← Luồng Customer – Bước 1+2+3: Đăng ký (OTP + Tạo tài khoản)
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { ArrowLeft } from "lucide-react-native";
import { ApiError } from "@/lib/api";
import { useApp } from "@/providers/AppProvider";

export default function RegisterScreen() {
  const router = useRouter();
  const {
    authBusy,
    registerCustomer,
    requestPhoneVerification,
    verifyPhoneOtp,
  } = useApp();
  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [verificationToken, setVerificationToken] = useState("");
  const [debugOtp, setDebugOtp] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [step, setStep] = useState<1 | 2 | 3>(1);// (step 1 = nhập SĐT, step 2 = nhập OTP, step 3 = hoàn thiện hồ sơ).
  // → step 1→2: gọi api.requestPhoneVerification (POST /auth/phone-verifications/request) ở handleRequestOtp
  // → step 2→3: gọi api.verifyPhoneOtp (POST /auth/phone-verifications/verify) ở handleVerifyOtp, lưu verificationToken
  // → step 3 xong: gọi api.register (POST /auth/register) ở handleRegister, tự login + claimWashHistory

  const handleRequestOtp = async () => {// ← Bước 1: Gửi OTP. Gọi POST /auth/phone-verifications/request. Lưu challenge_id và debug_otp.
    if (!phone) {
      Alert.alert("Thiếu số điện thoại", "Vui lòng nhập số điện thoại.");
      return;
    }

    try {
      const challenge = await requestPhoneVerification(phone);
      setChallengeId(challenge.challenge_id);
      setDebugOtp(challenge.debug_otp ?? null);
      setStep(2);
    } catch (error) {
      const message =
        error instanceof ApiError ? error.message : "Không thể gửi mã OTP.";
      Alert.alert("Lỗi OTP", message);
    }
  };

  const handleVerifyOtp = async () => {// ← Bước 2: Verify OTP. Gọi POST /auth/phone-verifications/verify. Lưu verificationToken để dùng ở Bước 3.
    if (!otp || !challengeId) {
      Alert.alert("Thiếu mã OTP", "Vui lòng nhập mã xác thực.");
      return;
    }

    try {
      const verification = await verifyPhoneOtp(challengeId, otp);
      setVerificationToken(verification.verification_token);
      setStep(3);
    } catch (error) {
      const message =
        error instanceof ApiError ? error.message : "OTP không hợp lệ.";
      Alert.alert("Không thể xác thực", message);
    }
  };

  const handleRegister = async () => {// ← Bước 3: Tạo tài khoản. Gọi POST /auth/register (kèm phone_verification_token). App tự login + claimWashHistory → redirect /(tabs).
    if (!verificationToken) {
      Alert.alert("Thiếu xác thực", "Vui lòng xác thực OTP trước.");
      return;
    }

    if (!password || password !== confirmPassword) {
      Alert.alert("Mật khẩu chưa đúng", "Vui lòng kiểm tra lại mật khẩu.");
      return;
    }

    try {
      const claim = await registerCustomer({
        phone,
        password,
        email: email || undefined,
        full_name: fullName || undefined,
        phone_verification_token: verificationToken,
      });
      const continueToApp = () => router.replace("/(tabs)");

      if (claim?.claimed_bookings) {
        Alert.alert(
          "Đã đồng bộ lịch sử",
          `Hệ thống đã liên kết ${claim.claimed_wash_histories} lượt sử dụng và cộng ${claim.awarded_points.toLocaleString("vi-VN")} điểm thưởng vào tài khoản.`,
          [{ text: "Tiếp tục", onPress: continueToApp }]
        );
        return;
      }

      if (claim?.retry_required) {
        Alert.alert(
          "Đăng ký thành công",
          "Tài khoản đã được tạo nhưng lịch sử khách vãng lai chưa thể đồng bộ. Hệ thống sẽ thử lại trong lần đăng nhập tiếp theo.",
          [{ text: "Tiếp tục", onPress: continueToApp }]
        );
        return;
      }

      continueToApp();
    } catch (error) {
      const message =
        error instanceof ApiError ? error.message : "Không thể đăng ký tài khoản.";
      Alert.alert("Đăng ký thất bại", message);
    }
  };

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
      return;
    }

    router.replace("/login");
  };

  return (
    <SafeAreaView className="flex-1 bg-background" edges={["top", "bottom"]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        className="flex-1"
      >
        <ScrollView
          contentContainerStyle={{ paddingBottom: 28 }}
          keyboardShouldPersistTaps="handled"
        >
          <View className="px-4 pt-5 pb-3 flex-row items-center gap-3">
            <TouchableOpacity onPress={handleBack}>
              <ArrowLeft size={22} color="#1a1a1a" strokeWidth={2.2} />
            </TouchableOpacity>
            <Text className="text-lg font-bold text-primary">Đăng ký tài khoản</Text>
          </View>

          <View className="px-4 pt-4">
            <Text className="text-3xl font-bold text-foreground">
              Bắt đầu với Carivo
            </Text>
            <Text className="text-sm text-muted-foreground mt-2 leading-6">
              Xác thực số điện thoại trước, sau đó hoàn thiện hồ sơ customer để
              đặt lịch trên ứng dụng.
            </Text>
          </View>

          <View className="mx-4 mt-6 rounded-2xl bg-card p-5 gap-4">
            <View className="flex-row gap-2">
              {[1, 2, 3].map((item) => (
                <View
                  key={item}
                  className={`h-2 flex-1 rounded-full ${
                    item <= step ? "bg-primary" : "bg-muted"
                  }`}
                />
              ))}
            </View>

            {step === 1 ? (
              <>
                <Text className="text-base font-semibold text-foreground">
                  1. Nhập số điện thoại
                </Text>
                <TextInput
                  value={phone}
                  onChangeText={setPhone}
                  keyboardType="phone-pad"
                  placeholder="0901234567"
                  placeholderTextColor="#94a3b8"
                  className="rounded-xl border border-border bg-input px-4 py-3 text-foreground"
                />
                <TouchableOpacity
                  disabled={authBusy}
                  onPress={handleRequestOtp}
                  className="bg-primary rounded-xl py-4 items-center"
                >
                  {authBusy ? (
                    <ActivityIndicator color="#ffffff" />
                  ) : (
                    <Text className="text-white font-semibold">Gửi mã OTP</Text>
                  )}
                </TouchableOpacity>
              </>
            ) : null}

            {step === 2 ? (
              <>
                <Text className="text-base font-semibold text-foreground">
                  2. Xác thực OTP
                </Text>
                <Text className="text-sm text-muted-foreground">
                  Mã đã được gửi tới {phone}. {debugOtp ? `OTP test: ${debugOtp}` : ""}
                </Text>
                <TextInput
                  value={otp}
                  onChangeText={setOtp}
                  keyboardType="number-pad"
                  placeholder="123456"
                  placeholderTextColor="#94a3b8"
                  className="rounded-xl border border-border bg-input px-4 py-3 text-foreground"
                />
                <TouchableOpacity
                  disabled={authBusy}
                  onPress={handleVerifyOtp}
                  className="bg-primary rounded-xl py-4 items-center"
                >
                  {authBusy ? (
                    <ActivityIndicator color="#ffffff" />
                  ) : (
                    <Text className="text-white font-semibold">Xác thực OTP</Text>
                  )}
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setStep(1)}>
                  <Text className="text-sm text-primary font-medium text-center">
                    Đổi số điện thoại
                  </Text>
                </TouchableOpacity>
              </>
            ) : null}

            {step === 3 ? (
              <>
                <Text className="text-base font-semibold text-foreground">
                  3. Hoàn thiện hồ sơ
                </Text>
                <TextInput
                  value={fullName}
                  onChangeText={setFullName}
                  placeholder="Họ và tên"
                  placeholderTextColor="#94a3b8"
                  className="rounded-xl border border-border bg-input px-4 py-3 text-foreground"
                />
                <TextInput
                  value={email}
                  onChangeText={setEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  placeholder="Email (không bắt buộc)"
                  placeholderTextColor="#94a3b8"
                  className="rounded-xl border border-border bg-input px-4 py-3 text-foreground"
                />
                <TextInput
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  placeholder="Mật khẩu"
                  placeholderTextColor="#94a3b8"
                  className="rounded-xl border border-border bg-input px-4 py-3 text-foreground"
                />
                <TextInput
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  secureTextEntry
                  placeholder="Nhập lại mật khẩu"
                  placeholderTextColor="#94a3b8"
                  className="rounded-xl border border-border bg-input px-4 py-3 text-foreground"
                />
                <TouchableOpacity
                  disabled={authBusy}
                  onPress={handleRegister}
                  className="bg-primary rounded-xl py-4 items-center"
                >
                  {authBusy ? (
                    <ActivityIndicator color="#ffffff" />
                  ) : (
                    <Text className="text-white font-semibold">Tạo tài khoản</Text>
                  )}
                </TouchableOpacity>
              </>
            ) : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
