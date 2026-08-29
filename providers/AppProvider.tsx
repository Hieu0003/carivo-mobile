import AsyncStorage from "@react-native-async-storage/async-storage";// ← Luồng Customer – Provider gốc cho auth + profile + token persist (AsyncStorage @carivo/access-token, @carivo/auth-user) + restore session
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { api } from "@/lib/api";
import {
  clearPushToken,
  getOrCreateExpoPushToken,
} from "@/lib/pushNotifications";
import type {
  PhoneVerificationChallenge,
  PhoneVerificationToken,
  UserPublic,
  WashHistoryClaimResult,
} from "@/lib/types";

interface RegisterPayload {
  email?: string;
  full_name?: string;
  password: string;
  phone: string;
  phone_verification_token: string;
}

export type UploadPurpose =
  | "USER_AVATAR"
  | "VEHICLE_PHOTO"
  | "BOOKING_PROBLEM"
  | "CUSTOMER_CASE_EVIDENCE"
  | "HANDOVER_DOCUMENT"
  | "REVIEW";

export interface UploadedFile {
  id: string;
  url: string;
  purpose?: UploadPurpose;
}

interface AppContextValue {
  accessToken: string | null;
  authUser: UserPublic | null;
  profile: UserPublic | null;
  authBusy: boolean;
  isAuthenticated: boolean;
  isHydrated: boolean;
  login: (
    phone: string,
    password: string
  ) => Promise<WashHistoryClaimResult | null>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  requestPhoneVerification: (
    phone: string,
    purpose?: "REGISTER" | "CHANGE_PHONE"
  ) => Promise<PhoneVerificationChallenge>;
  verifyPhoneOtp: (
    challengeId: string,
    otp: string
  ) => Promise<PhoneVerificationToken>;
  registerCustomer: (
    payload: RegisterPayload
  ) => Promise<WashHistoryClaimResult | null>;
  forgotPassword: (phone: string) => Promise<void>;
  resetPassword: (
    phone: string,
    resetToken: string,
    newPassword: string
  ) => Promise<void>;
  updateProfile: (payload: {
    full_name?: string;
    email?: string | null;
    avatar_url?: string | null;
    phone?: string;
    current_password?: string;
    phone_verification_token?: string;
  }) => Promise<void>;
  changePassword: (
    currentPassword: string,
    newPassword: string
  ) => Promise<void>;
  uploadImage: (
    uri: string,
    mimeType?: string,
    purpose?: UploadPurpose
  ) => Promise<UploadedFile>;
}

const TOKEN_STORAGE_KEY = "@carivo/access-token";
const USER_STORAGE_KEY = "@carivo/auth-user";

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<UserPublic | null>(null);
  const [profile, setProfile] = useState<UserPublic | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [isHydrated, setIsHydrated] = useState(false);

  // Restore session on mount
  useEffect(() => {// ← Mở app: restore token + user từ AsyncStorage. Validate bằng GET /users/me. Token hợp lệ → set state + getOrCreateExpoPushToken. Token hết hạn → xóa AsyncStorage.
    let cancelled = false;

    (async () => {
      try {
        const [[, storedToken], [, storedUser]] = await AsyncStorage.multiGet([
          TOKEN_STORAGE_KEY,
          USER_STORAGE_KEY,
        ]);

        if (cancelled) return;

        if (storedToken) {
          setAccessToken(storedToken);
          if (storedUser) {
            try {
              setAuthUser(JSON.parse(storedUser) as UserPublic);
            } catch {
              // ignore corrupted JSON
            }
          }
          // Validate token by fetching fresh profile in the background
          try {
            const response = await api.getProfile(storedToken);
            if (!cancelled) {
              setProfile(response.data);
              if (response.data) setAuthUser(response.data);
            }
            // Re-register push notifications for this authenticated session
            void getOrCreateExpoPushToken();
          } catch {
            // Token invalid / expired — clear storage silently
            if (!cancelled) {
              await AsyncStorage.multiRemove([TOKEN_STORAGE_KEY, USER_STORAGE_KEY]);
              setAccessToken(null);
              setAuthUser(null);
              setProfile(null);
            }
          }
        }
      } finally {
        if (!cancelled) setIsHydrated(true);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  const refreshProfile = useCallback(async () => {// ← Refresh profile thủ công. Gọi GET /users/me. Cập nhật profile + authUser state.
    if (!accessToken) {
      setProfile(null);
      return;
    }

    const response = await api.getProfile(accessToken);
    setProfile(response.data);
    setAuthUser(response.data);
  }, [accessToken]);

  const login = async (phone: string, password: string) => {// ← Bước 4 đăng nhập: gọi POST /auth/login. Lưu accessToken + user vào AsyncStorage. Tự fetch profile (GET /users/me) + claimWashHistory + đăng ký push token.
    setAuthBusy(true);
    try {
      const response = await api.login(phone, password);
      const token = response.data.access_token;
      const user = response.data.user;
      setAccessToken(token);
      setAuthUser(user);
      await AsyncStorage.multiSet([
        [TOKEN_STORAGE_KEY, token],
        [USER_STORAGE_KEY, JSON.stringify(user)],
      ]);
      try {
        const profileResponse = await api.getProfile(token);
        setProfile(profileResponse.data);
        if (profileResponse.data) {
          setAuthUser(profileResponse.data);
          await AsyncStorage.setItem(
            USER_STORAGE_KEY,
            JSON.stringify(profileResponse.data)
          );
        }
      } catch {
        // profile fetch failure should not block login
      }
      let walkInHistoryClaim: WashHistoryClaimResult | null = null;
      if (user.role === "CUSTOMER") {
        try {
          const claimResponse = await api.claimWashHistory(token);
          walkInHistoryClaim = claimResponse.data;
        } catch {
          walkInHistoryClaim = null;
        }
      }
      // Register for push notifications after successful login
      void getOrCreateExpoPushToken();
      return walkInHistoryClaim;
    } finally {
      setAuthBusy(false);
    }
  };

  const logout = async () => {// ← Đăng xuất. Gọi POST /auth/logout (best-effort, fail vẫn tiếp tục local). Sau đó xóa AsyncStorage + clearPushToken + reset state.
    setAuthBusy(true);
    try {
      if (accessToken) {
        try {
          await api.logout(accessToken);
        } catch {
          // Local logout should still proceed if the server cookie session is absent.
        }
      }
    } finally {
      await AsyncStorage.multiRemove([TOKEN_STORAGE_KEY, USER_STORAGE_KEY]);
      await clearPushToken();
      setAccessToken(null);
      setAuthUser(null);
      setProfile(null);
      setAuthBusy(false);
    }
  };

  const requestPhoneVerification = async (// ← Bước 1 đăng ký: gọi POST /auth/phone-verifications/request. Trả về PhoneVerificationChallenge (challenge_id, debug_otp).
    phone: string,
    purpose: "REGISTER" | "CHANGE_PHONE" = "REGISTER"
  ) => {
    const response = await api.requestPhoneVerification(phone, purpose);
    return response.data;
  };

  const verifyPhoneOtp = async (challengeId: string, otp: string) => {// ← Bước 2 đăng ký: gọi POST /auth/phone-verifications/verify. Trả về PhoneVerificationToken (verification_token).
    const response = await api.verifyPhoneOtp(challengeId, otp);
    return response.data;
  };

  const registerCustomer = async (payload: RegisterPayload) => {// ← Bước 3 đăng ký: gọi POST /auth/register (kèm phone_verification_token). Tự login + claimWashHistory (POST /wash-histories/claim). Trả về WashHistoryClaimResult nếu có.
    setAuthBusy(true);
    try {
      const registration = await api.register(payload);
      const loginClaim = await login(payload.phone, payload.password);
      const registrationClaim =
        registration.data.walk_in_history_claim ?? null;

      if (registrationClaim?.retry_required) {
        return loginClaim ?? registrationClaim;
      }

      return registrationClaim;
    } finally {
      setAuthBusy(false);
    }
  };

  const forgotPassword = async (phone: string) => {// ← Quên MK: gọi POST /auth/forgot-password.
    await api.forgotPassword(phone);
  };

  const resetPassword = async (// ← Đặt lại MK: gọi POST /auth/reset-password (kèm reset_token + new_password).
    phone: string,
    resetToken: string,
    newPassword: string
  ) => {
    await api.resetPassword(phone, resetToken, newPassword);
  };

  const updateProfile = async (payload: {// ← Cập nhật hồ sơ: gọi PATCH /users/me. Cập nhật profile + authUser state + AsyncStorage @carivo/auth-user.
    full_name?: string;
    email?: string | null;
    avatar_url?: string | null;
    phone?: string;
    current_password?: string;
    phone_verification_token?: string;
  }) => {
    if (!accessToken) {
      throw new Error("Dang nhap de tiep tuc");
    }

    const response = await api.updateProfile(accessToken, payload);
    setProfile(response.data);
    setAuthUser((current) => ({ ...(current ?? {}), ...response.data }));
    await AsyncStorage.setItem(
      USER_STORAGE_KEY,
      JSON.stringify({ ...(authUser ?? {}), ...response.data })
    );
  };

  const changePassword = async (// ← Đổi MK: gọi POST /auth/change-password (kèm current_password + new_password). Yêu cầu đã login.
    currentPassword: string,
    newPassword: string
  ) => {
    if (!accessToken) {
      throw new Error("Dang nhap de tiep tuc");
    }
    await api.changePassword(accessToken, currentPassword, newPassword);
  };

  const uploadImage = async (// ← Upload file (avatar/review/handover evidence): POST /uploads (multipart/form-data). Trả { id, url, purpose }. Dùng bởi edit-profile + review + handover report.
    uri: string,
    mimeType?: string,
    purpose: UploadPurpose = "USER_AVATAR"
  ) => {
    if (!accessToken) {
      throw new Error("Dang nhap de tiep tuc");
    }

    const formData = new FormData();
    const fileName = uri.split("/").pop() ?? `avatar-${Date.now()}.jpg`;
    formData.append("file", {
      uri,
      name: fileName,
      type: mimeType ?? "image/jpeg",
    } as unknown as Blob);
    formData.append("purpose", purpose);

    const response = await api.uploadFile(accessToken, formData);
    return { ...response.data, purpose };
  };

  const value = useMemo<AppContextValue>(
    () => ({
      accessToken,
      authUser,
      profile,
      authBusy,
      isAuthenticated: Boolean(accessToken),
      isHydrated,
      login,
      logout,
      refreshProfile,
      requestPhoneVerification,
      verifyPhoneOtp,
      registerCustomer,
      forgotPassword,
      resetPassword,
      updateProfile,
      changePassword,
      uploadImage,
    }),
    [accessToken, authBusy, authUser, profile, isHydrated, refreshProfile]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const context = useContext(AppContext);

  if (!context) {
    throw new Error("useApp must be used within AppProvider");
  }

  return context;
}
