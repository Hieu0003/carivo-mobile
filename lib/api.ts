import type {
  ApiEnvelope,
  AuthTokenPayload,
  AvailableSlotsPayload,
  Booking,
  BookingHandover,
  BookingIncident,
  BookingIncidentActiveResponse,
  BookingInspection,
  BookingViolationAppeal,
  BookingViolationHistory,
  BookingViolationStatus,
  CustomerCase,
  CustomerCaseDetailResponse,
  CustomerCaseStatus,
  CustomerPaymentResponse,
  CustomerVoucher,
  FavoriteGarage,
  Garage,
  GarageReview,
  FeedbackRewardStatus,
  LoyaltySummary,
  LoyaltyTierRule,
  LoyaltyTransaction,
  NotificationItem,
  PaymentTransaction,
  PriceQuote,
  PhoneVerificationChallenge,
  PhoneVerificationToken,
  Promotion,
  ReviewEligibility,
  ReviewMutationPayload,
  ReviewSort,
  ReviewSummary,
  ServicePackage,
  Survey,
  SurveyResponse,
  SurveyQuestion,
  UserPublic,
  Vehicle,
  VoucherStatus,
  VoucherTemplate,
  VoucherTemplateRedemptionResult,
  VoucherType,
  Waitlist,
  WashHistory,
  WashHistoryClaimResult,
} from "@/lib/types";

const API_ROOT =
  process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, "") ??
  "https://wdp301-project-backend.onrender.com/api/v1";

export type QueryValue = string | number | boolean | null | undefined | string[];

export class ApiError extends Error {
  status: number;
  body: unknown;

  constructor(message: string, status: number, body: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

interface RequestOptions {
  body?: BodyInit | Record<string, unknown>;
  headers?: HeadersInit;
  isFormData?: boolean;
  method?: "GET" | "POST" | "PATCH" | "DELETE";
  query?: Record<string, QueryValue>;
  token?: string | null;
}

function buildUrl(path: string, query?: Record<string, QueryValue>) {
  const url = new URL(`${API_ROOT}${path}`);

  if (!query) {
    return url.toString();
  }

  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") {
      continue;
    }

    if (Array.isArray(value)) {
      if (value.length > 0) {
        url.searchParams.set(key, value.join(","));
      }
      continue;
    }

    url.searchParams.set(key, String(value));
  }

  return url.toString();
}

async function request<T>(path: string, options: RequestOptions = {}) {
  const { body, headers, isFormData, method = "GET", query, token } = options;
  const response = await fetch(buildUrl(path, query), {
    method,
    headers: {
      Accept: "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(!body || isFormData ? {} : { "Content-Type": "application/json" }),
      ...headers,
    },
    body:
      body && typeof body === "object" && !(body instanceof FormData)
        ? JSON.stringify(body)
        : (body as BodyInit | undefined),
    credentials: "include",
  });

  const rawText = await response.text();
  const payload = rawText ? safeJsonParse(rawText) : null;

  if (!response.ok) {
    const message =
      getPayloadMessage(payload) ||
      response.statusText ||
      "Yeu cau that bai";
    throw new ApiError(message, response.status, payload);
  }

  return payload as T;
}

function safeJsonParse(value: string) {
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

function getPayloadMessage(payload: unknown) {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  const candidate = (payload as { message?: unknown }).message;
  return typeof candidate === "string" ? candidate : null;
}

export const api = {// ← lib/api.ts: Centralized API client cho toàn bộ luồng Customer. Mỗi hàm bên dưới tương ứng 1 endpoint BE (xem README LuongCustomer.docx).
  requestPhoneVerification(// ← Bước 1 đăng ký: POST /auth/phone-verifications/request → trả { challenge_id, debug_otp }.
    phone: string,
    purpose: "REGISTER" | "CHANGE_PHONE" = "REGISTER"
  ) {
    return request<ApiEnvelope<PhoneVerificationChallenge>>(
      "/auth/phone-verifications/request",  //	Hàm gọi API: api.requestPhoneVerification 
      {
        method: "POST",
        body: { phone, purpose },
      }
    );
  },

  verifyPhoneOtp(challengeId: string, otp: string) {// ← Bước 2 đăng ký: POST /auth/phone-verifications/verify → trả { verification_token }.
    return request<ApiEnvelope<PhoneVerificationToken>>(
      "/auth/phone-verifications/verify",
      {
        method: "POST",
        body: { challenge_id: challengeId, otp },
      }
    );
  },

  register(body: {// ← Bước 3 đăng ký: POST /auth/register → trả { user, walk_in_history_claim }.
    phone: string;
    password: string;
    email?: string;
    full_name?: string;
    phone_verification_token: string;
  }) {
    return request<
      ApiEnvelope<{
        user: UserPublic;
        walk_in_history_claim?: WashHistoryClaimResult;
      }>
    >("/auth/register", {
      method: "POST",
      body,
    });
  },

  login(phone: string, password: string) {// ← Bước 4 đăng nhập: POST /auth/login → trả { access_token, user }.
    return request<ApiEnvelope<AuthTokenPayload>>("/auth/login", {
      method: "POST",
      body: { phone, password },
    });
  },

  refreshToken() {// ← Refresh token: POST /auth/refresh → trả access_token mới.
    return request<ApiEnvelope<AuthTokenPayload>>("/auth/refresh", {
      method: "POST",
    });
  },

  logout(token?: string | null) {// ← Đăng xuất: POST /auth/logout (gọi từ AppProvider.logout).
    return request<ApiEnvelope<{ message?: string }>>("/auth/logout", {
      method: "POST",
      token,
    });
  },

  getCurrentAuthUser(token: string) {// ← Lấy thông tin user hiện tại (sau login/refresh): GET /auth/me → trả { user }.
    return request<ApiEnvelope<{ user: UserPublic } | UserPublic>>("/auth/me", {
      token,
    });
  },

  forgotPassword(phone: string) {// ← Quên mật khẩu: POST /auth/forgot-password → BE gửi OTP/SMS reset về SĐT.
    return request<ApiEnvelope<{ message?: string }>>("/auth/forgot-password", {
      method: "POST",
      body: { phone },
    });
  },

  resetPassword(phone: string, resetToken: string, newPassword: string) {// ← Đặt lại mật khẩu: POST /auth/reset-password (sau khi nhận OTP từ forgot).
    return request<ApiEnvelope<{ message?: string }>>("/auth/reset-password", {
      method: "POST",
      body: {
        phone,
        reset_token: resetToken,
        new_password: newPassword,
      },
    });
  },

  getProfile(token: string) {// ← Hồ sơ cá nhân: GET /users/me → trả UserPublic (màn Profile).
    return request<ApiEnvelope<UserPublic>>("/users/me", { token });
  },

  updateProfile(// ← Cập nhật hồ sơ: PATCH /users/me (full_name, email, avatar, phone, password hiện tại…).
    token: string,
    body: {
      full_name?: string;
      email?: string | null;
      avatar_url?: string | null;
      phone?: string;
      current_password?: string;
      phone_verification_token?: string;
    }
  ) {
    return request<ApiEnvelope<UserPublic>>("/users/me", {
      method: "PATCH",
      token,
      body,
    });
  },

  getGarages(query?: Record<string, QueryValue>) {// ← Danh sách garage: GET /garages?query (màn Home/Explore).
    return request<ApiEnvelope<Garage[]>>("/garages", { query });
  },

  getGarage(id: string) {// ← Chi tiết 1 garage: GET /garages/:id (màn GarageDetail).
    return request<ApiEnvelope<Garage>>(`/garages/${id}`);
  },

  getServicePackages(query?: Record<string, QueryValue>) {// ← Danh sách gói dịch vụ: GET /service-packages?query (lọc theo garage/loại xe).
    return request<ApiEnvelope<ServicePackage[]>>("/service-packages", {
      query,
    });
  },

  getServicePackage(id: string) {// ← Chi tiết 1 gói dịch vụ: GET /service-packages/:id.
    return request<ApiEnvelope<ServicePackage>>(`/service-packages/${id}`);
  },

  getPromotions(query?: Record<string, QueryValue>) {// ← Danh sách khuyến mãi public: GET /promotions?query.
    return request<ApiEnvelope<Promotion[]>>("/promotions", { query });
  },

  validatePromotion(// ← Kiểm tra mã KM hợp lệ + tính discount: POST /promotions/validate (dùng khi tạo booking).
    token: string,
    promotionCode: string,
    servicePackageId: string,
    quoteId?: string
  ) {
    return request<
      ApiEnvelope<{
        promotion: Promotion;
        discount_amount: number;
        final_price: number;
      }>
    >("/promotions/validate", {
      method: "POST",
      token,
      body: {
        promotion_code: promotionCode,
        service_package_id: servicePackageId,
        quote_id: quoteId,
      },
    });
  },

  getAvailableSlots(// ← Lấy slot trống trong ngày: GET /bookings/available-slots?garage_id&service_package_id&date&...
    params: {
      garage_id: string;
      service_package_id: string;
      vehicle_id?: string;
      add_on_service_ids?: string[];
      date?: string;
      start_date?: string;
      days?: number;
    },
    token?: string | null
  ) {
    return request<ApiEnvelope<AvailableSlotsPayload>>("/bookings/available-slots", {
      query: params,
      token,
    });
  },

  createPriceQuote(// ← Tạo báo giá tạm thời: POST /pricing/quotes → trả PriceQuote (quote_id dùng khi validate KM/voucher, tạo booking).
    token: string,
    body: {
      garage_id: string;
      vehicle_id: string;
      service_package_id: string;
      add_on_service_ids?: string[];
      effective_at?: string;
    }
  ) {
    return request<ApiEnvelope<PriceQuote>>("/pricing/quotes", {
      method: "POST",
      token,
      body,
    });
  },

  getVehicles(token: string, query?: Record<string, QueryValue>) {// ← Danh sách xe của tôi: GET /vehicles?query (màn MyVehicles).
    return request<ApiEnvelope<Vehicle[]>>("/vehicles", { token, query });
  },

  createVehicle(// ← Thêm xe mới: POST /vehicles (biển số, loại xe, động cơ, hãng, màu…).
    token: string,
    body: {
      raw_license_plate: string;
      vehicle_type: "MOTORBIKE" | "CAR";
      engine_type: "GASOLINE" | "ELECTRIC";
      motorbike_cc_group?: "UNDER_175CC" | "OVER_175CC";
      car_body_type?:
        | "HATCHBACK"
        | "SEDAN"
        | "SUV"
        | "MPV"
        | "PICKUP"
        | "VAN";
      seat_count?: number;
      brand?: string;
      model?: string;
      color?: string;
      is_default?: boolean;
    }
  ) {
    return request<ApiEnvelope<Vehicle>>("/vehicles", {
      method: "POST",
      token,
      body,
    });
  },

  updateVehicle(// ← Sửa thông tin xe: PATCH /vehicles/:id.
    token: string,
    id: string,
    body: Record<string, unknown>
  ) {
    return request<ApiEnvelope<Vehicle>>(`/vehicles/${id}`, {
      method: "PATCH",
      token,
      body,
    });
  },

  deleteVehicle(token: string, id: string) {// ← Xóa xe: DELETE /vehicles/:id.
    return request<ApiEnvelope<Vehicle>>(`/vehicles/${id}`, {
      method: "DELETE",
      token,
    });
  },

  getBookings(token: string, query?: Record<string, QueryValue>) {// ← Danh sách booking của tôi: GET /bookings?query (lọc status/date).
    return request<ApiEnvelope<Booking[]>>("/bookings", { token, query });
  },

  createBooking(// ← Tạo booking mới: POST /bookings (xe, garage, gói DV, giờ, KM, voucher, điểm…).
    token: string,
    body: {
      garage_id: string;
      vehicle_id: string;
      service_package_id: string;
      add_on_service_ids?: string[];
      quote_id?: string;
      start_time: string;
      promotion_code?: string;
      voucher_code?: string;
      used_points?: number;
      note?: string;
    }
  ) {
    return request<ApiEnvelope<Booking>>("/bookings", {
      method: "POST",
      token,
      body,
    });
  },

  cancelBooking(token: string, id: string, reason?: string) {// ← Hủy booking: PATCH /bookings/:id/cancel (kèm lý do nếu có).
    return request<ApiEnvelope<Booking>>(`/bookings/${id}/cancel`, {
      method: "PATCH",
      token,
      body: reason ? { reason } : {},
    });
  },

  getLoyaltySummary(token: string) {// ← Tổng quan điểm thưởng: GET /loyalty/me → LoyaltySummary (màn Rewards).
    return request<ApiEnvelope<LoyaltySummary>>("/loyalty/me", { token });
  },

  getLoyaltyTransactions(token: string) {// ← Lịch sử cộng/trừ điểm: GET /loyalty/me/transactions.
    return request<ApiEnvelope<LoyaltyTransaction[]>>(
      "/loyalty/me/transactions",
      { token }
    );
  },

  getLoyaltyTierRules(token?: string | null) {// ← Bảng quy tắc hạng (Bronze→Silver→Gold…): GET /loyalty/tier-rules.
    return request<ApiEnvelope<LoyaltyTierRule[]>>("/loyalty/tier-rules", {
      token: token ?? undefined,
    });
  },

  redeemPreview(// ← Xem trước số điểm được dùng + tiền giảm: POST /loyalty/redeem-preview (khi chọn used_points).
    token: string,
    body: {
      service_package_id: string;
      quote_id?: string;
      promotion_id?: string;
      promotion_code?: string;
      voucher_code?: string;
      used_points: number;
    }
  ) {
    return request<
      ApiEnvelope<{
        original_price?: number;
        promotion_discount_amount?: number;
        price_after_promotion?: number;
        available_points?: number;
        used_points?: number;
        point_value_amount?: number;
        discount_amount?: number;
        final_price?: number;
        points_discount_amount?: number;
      }>
    >("/loyalty/redeem-preview", {
      method: "POST",
      token,
      body,
    });
  },

  getNotifications(token: string) {// ← Danh sách thông báo: GET /notifications (màn Notifications).
    return request<ApiEnvelope<NotificationItem[]>>("/notifications", { token });
  },

  getUnreadNotificationCount(token: string) {// ← Số thông báo chưa đọc (badge chuông): GET /notifications/unread-count.
    return request<ApiEnvelope<{ unread_count: number }>>(
      "/notifications/unread-count",
      { token }
    );
  },

  markAllNotificationsRead(token: string) {// ← Đánh dấu tất cả đã đọc: PATCH /notifications/mark-all-read.
    return request<ApiEnvelope<{ modified_count: number }>>(
      "/notifications/mark-all-read",
      {
        method: "PATCH",
        token,
      }
    );
  },

  markNotificationRead(token: string, id: string) {// ← Đánh dấu 1 thông báo đã đọc: PATCH /notifications/:id/read.
    return request<ApiEnvelope<NotificationItem>>(`/notifications/${id}/read`, {
      method: "PATCH",
      token,
    });
  },

  deleteNotification(token: string, id: string) {// ← Xóa 1 thông báo: DELETE /notifications/:id.
    return request<ApiEnvelope<NotificationItem>>(`/notifications/${id}`, {
      method: "DELETE",
      token,
    });
  },

  getWashHistories(token: string, query?: Record<string, QueryValue>) {// ← Lịch sử rửa xe (walk-in + booking): GET /wash-histories?query.
    return request<ApiEnvelope<WashHistory[]>>("/wash-histories", {
      token,
      query,
    });
  },

  getAvailableSurveys(token: string, bookingId: string) {// ← Lấy khảo sát khả dụng cho 1 booking: GET /surveys/available?booking_id.
    return request<ApiEnvelope<Survey[]>>("/surveys/available", {
      token,
      query: { booking_id: bookingId },
    });
  },

  getBookingViolationStatus(token: string) {// ← Trạng thái vi phạm booking hiện tại: GET /booking-violations/me.
    return request<ApiEnvelope<BookingViolationStatus>>(
      "/booking-violations/me",
      { token }
    );
  },

  getBookingViolationHistory(// ← Lịch sử vi phạm: GET /booking-violations/me/history?query.
    token: string,
    query?: Record<string, QueryValue>
  ) {
    return request<ApiEnvelope<BookingViolationHistory[]>>(
      "/booking-violations/me/history",
      { token, query }
    );
  },

  getBookingViolationAppeals(// ← Danh sách đơn khiếu nại vi phạm của tôi: GET /booking-violations/me/appeals?query.
    token: string,
    query?: Record<string, QueryValue>
  ) {
    return request<ApiEnvelope<BookingViolationAppeal[]>>(
      "/booking-violations/me/appeals",
      { token, query }
    );
  },

  createBookingViolationAppeal(// ← Gửi đơn khiếu nại: POST /booking-violations/me/appeals (event_id + lý do).
    token: string,
    body: { event_id: string; reason: string }
  ) {
    return request<ApiEnvelope<BookingViolationAppeal>>(
      "/booking-violations/me/appeals",
      {
        method: "POST",
        token,
        body,
      }
    );
  },

  getFeedbackRewardStatus(token: string, bookingId: string) {// ← Trạng thái nhận thưởng feedback (đã nhận/chưa): GET /feedback-rewards/status?booking_id.
    return request<ApiEnvelope<FeedbackRewardStatus>>(
      "/feedback-rewards/status",
      {
        token,
        query: { booking_id: bookingId },
      }
    );
  },

  logoutAll(token: string) {// ← Đăng xuất khỏi tất cả thiết bị: POST /auth/logout-all (dùng từ màn Security).
    return request<ApiEnvelope<{ message?: string }>>("/auth/logout-all", {
      method: "POST",
      token,
    });
  },

  changePassword(token: string, currentPassword: string, newPassword: string) {// ← Đổi mật khẩu (khi đã đăng nhập): POST /auth/change-password.
    return request<ApiEnvelope<{ message?: string }>>("/auth/change-password", {
      method: "POST",
      token,
      body: { current_password: currentPassword, new_password: newPassword },
    });
  },

  getBooking(token: string, id: string) {// ← Chi tiết 1 booking: GET /bookings/:id (màn BookingDetail).
    return request<ApiEnvelope<Booking>>(`/bookings/${id}`, { token });
  },

  createPayosPayment(token: string, bookingId: string) {// ← Tạo link thanh toán PayOS: POST /payments/bookings/:bookingId/payos → trả checkoutUrl.
    return request<ApiEnvelope<CustomerPaymentResponse>>(
      `/payments/bookings/${bookingId}/payos`,
      {
        method: "POST",
        token,
        body: {},
      }
    );
  },

  getPayosPayment(token: string, bookingId: string) {// ← Lấy trạng thái thanh toán PayOS của booking: GET /payments/bookings/:bookingId/payos.
    return request<ApiEnvelope<CustomerPaymentResponse>>(
      `/payments/bookings/${bookingId}/payos`,
      { token }
    );
  },

  cancelPayosPayment(token: string, paymentId: string, reason?: string) {// ← Hủy giao dịch PayOS: PATCH /payments/:paymentId/cancel (kèm lý do).
    return request<ApiEnvelope<CustomerPaymentResponse>>(
      `/payments/${paymentId}/cancel`,
      {
        method: "PATCH",
        token,
        body: reason ? { reason } : {},
      }
    );
  },

  getVehicle(token: string, id: string) {// ← Chi tiết 1 xe: GET /vehicles/:id.
    return request<ApiEnvelope<Vehicle>>(`/vehicles/${id}`, { token });
  },

  getPromotion(id: string) {// ← Chi tiết 1 khuyến mãi: GET /promotions/:id.
    return request<ApiEnvelope<Promotion>>(`/promotions/${id}`);
  },

  getWashHistory(token: string, id: string) {// ← Chi tiết 1 lần rửa xe: GET /wash-histories/:id (màn HistoryDetail).
    return request<ApiEnvelope<WashHistory>>(`/wash-histories/${id}`, { token });
  },

  uploadFile(token: string, formData: FormData) {// ← Upload ảnh/file (avatar, ảnh xe, bằng chứng case): POST /uploads (multipart) → trả { url, id }.
    return request<ApiEnvelope<{ url: string; id: string }>>("/uploads", {
      method: "POST",
      token,
      body: formData,
      isFormData: true,
    });
  },

  deleteUpload(token: string, id: string) {// ← Xóa file đã upload: DELETE /uploads/:id.
    return request<ApiEnvelope<{ message?: string }>>(`/uploads/${id}`, {
      method: "DELETE",
      token,
    });
  },

  // ===== Customer Vouchers =====
  getMyVouchers(// ← Voucher của tôi: GET /customer-vouchers?status (ACTIVE/USED/EXPIRED).
    token: string,
    query?: Record<string, QueryValue> & { status?: VoucherStatus }
  ) {
    return request<ApiEnvelope<CustomerVoucher[]>>("/customer-vouchers", {
      token,
      query,
    });
  },

  validateVoucher(// ← Kiểm tra mã voucher hợp lệ + tính giảm: POST /customer-vouchers/validate.
    token: string,
    voucherCode: string,
    servicePackageId: string,
    quoteId?: string
  ) {
    return request<
      ApiEnvelope<{
        voucher: CustomerVoucher;
        discount_amount: number;
        final_amount: number;
      }>
    >("/customer-vouchers/validate", {
      method: "POST",
      token,
      body: {
        code: voucherCode,
        service_package_id: servicePackageId,
        quote_id: quoteId,
      },
    });
  },

  // ===== Voucher Templates (đổi voucher bằng điểm tích lũy) =====
  getVoucherTemplates(// ← Danh sách voucher đổi điểm khả dụng (đã lọc theo hạng + còn hạn + còn hàng): GET /voucher-templates?query → meta.available_points là số điểm hiện có.
    token: string,
    query?: Record<string, QueryValue> & {
      search?: string;
      voucher_type?: VoucherType;
    }
  ) {
    return request<ApiEnvelope<VoucherTemplate[]>>("/voucher-templates", {
      token,
      query,
    });
  },

  redeemVoucherTemplate(// ← Đổi điểm lấy voucher: POST /voucher-templates/:id/redeem → voucher toàn hệ thống, dùng được mọi garage khi đặt lịch.
    token: string,
    voucherTemplateId: string
  ) {
    return request<ApiEnvelope<VoucherTemplateRedemptionResult>>(
      `/voucher-templates/${voucherTemplateId}/redeem`,
      {
        method: "POST",
        token,
        body: {},
      }
    );
  },

  // ===== Garage Favorites =====
  getFavoriteGarages(token: string) {// ← Danh sách garage đã đánh dấu yêu thích: GET /garages/favorites.
    return request<ApiEnvelope<FavoriteGarage[]>>("/garages/favorites", {
      token,
    });
  },

  toggleGarageFavorite(token: string, garageId: string) {// ← Bật/tắt yêu thích garage: POST /garages/:garageId/favorite → trả { favorited: bool }.
    return request<ApiEnvelope<{ favorited: boolean }>>(
      `/garages/${garageId}/favorite`,
      {
        method: "POST",
        token,
        body: {},
      }
    );
  },

  // ===== Garage Reviews =====
  getGarageReviews(garageId: string, query?: Record<string, QueryValue>) {// ← Tất cả review của garage: GET /garages/:garageId/reviews?query (rating, sort).
    return request<ApiEnvelope<GarageReview[]>>(
      `/garages/${garageId}/reviews`,
      { query }
    );
  },

  getGarageReviewSummary(garageId: string) {// ← Tổng hợp điểm trung bình + số lượt review: GET /garages/:garageId/review-summary.
    return request<ApiEnvelope<ReviewSummary>>(
      `/garages/${garageId}/review-summary`
    );
  },

  getServicePackageReviews(// ← Review theo gói dịch vụ: GET /service-packages/:id/reviews?rating&sort&has_comment.
    servicePackageId: string,
    query?: Record<string, QueryValue> & {
      rating?: number;
      has_comment?: boolean;
      sort?: ReviewSort;
    }
  ) {
    return request<ApiEnvelope<GarageReview[]>>(
      `/service-packages/${servicePackageId}/reviews`,
      { query }
    );
  },

  getServicePackageReviewSummary(servicePackageId: string) {// ← Tổng hợp review của 1 gói DV: GET /service-packages/:id/review-summary.
    return request<ApiEnvelope<ReviewSummary>>(
      `/service-packages/${servicePackageId}/review-summary`
    );
  },

  createGarageReview(// ← Tạo review cho garage (legacy): POST /garages/:garageId/reviews.
    token: string,
    garageId: string,
    body: {
      booking_id: string;
      rating?: number;
      garage_rating?: number;
      service_rating?: number;
      comment?: string | null;
      upload_ids?: string[];
      is_anonymous?: boolean;
    }
  ) {
    return request<ApiEnvelope<GarageReview>>(
      `/garages/${garageId}/reviews`,
      {
        method: "POST",
        token,
        body,
      }
    );
  },

  getReviewEligibility(token: string, bookingId: string) {// ← Kiểm tra booking này có đủ điều kiện review không: GET /reviews/eligibility?booking_id.
    return request<ApiEnvelope<ReviewEligibility>>("/reviews/eligibility", {
      token,
      query: { booking_id: bookingId },
    });
  },

  createReview(// ← Tạo review mới (endpoint chuẩn): POST /reviews (gắn với booking_id).
    token: string,
    body: ReviewMutationPayload & { booking_id: string }
  ) {
    return request<ApiEnvelope<GarageReview>>("/reviews", {
      method: "POST",
      token,
      body: { ...body },
    });
  },

  getMyReviews(// ← Review của tôi: GET /reviews/mine?garage_id&service_package_id&moderation_status.
    token: string,
    query?: Record<string, QueryValue> & {
      garage_id?: string;
      service_package_id?: string;
      moderation_status?: string;
    }
  ) {
    return request<ApiEnvelope<GarageReview[]>>("/reviews/mine", {
      token,
      query,
    });
  },

  getMyReviewByBooking(token: string, bookingId: string) {// ← Lấy review tôi đã viết cho 1 booking cụ thể: GET /reviews/by-booking/:bookingId.
    return request<ApiEnvelope<GarageReview>>(
      `/reviews/by-booking/${bookingId}`,
      { token }
    );
  },

  updateMyReview(// ← Sửa review của tôi: PATCH /reviews/:reviewId.
    token: string,
    reviewId: string,
    body: Partial<ReviewMutationPayload>
  ) {
    return request<ApiEnvelope<GarageReview>>(`/reviews/${reviewId}`, {
      method: "PATCH",
      token,
      body,
    });
  },

  deleteMyReview(token: string, reviewId: string) {// ← Xóa review của tôi: DELETE /reviews/:reviewId.
    return request<ApiEnvelope<GarageReview>>(`/reviews/${reviewId}`, {
      method: "DELETE",
      token,
    });
  },

  // ===== Customer Cases =====
  getMyCustomerCases(// ← Danh sách case hỗ trợ của tôi: GET /customer-cases?status&category&booking_id&case_code.
    token: string,
    query?: Record<string, QueryValue> & {
      status?: CustomerCaseStatus;
      category?: string;
      booking_id?: string;
      case_code?: string;
    }
  ) {
    return request<ApiEnvelope<CustomerCase[]>>("/customer-cases", {
      token,
      query,
    });
  },

  getCustomerCaseDetail(token: string, id: string) {// ← Chi tiết 1 case (kèm messages, evidence, timeline): GET /customer-cases/:id.
    return request<ApiEnvelope<CustomerCaseDetailResponse>>(
      `/customer-cases/${id}`,
      { token }
    );
  },

  // ===== Survey responses =====
  submitSurveyResponse(// ← Gửi câu trả lời khảo sát: POST /surveys/:surveyId/responses.
    token: string,
    surveyId: string,
    body: { booking_id: string; answers: { question_id: string; value: unknown }[] }
  ) {
    return request<ApiEnvelope<SurveyResponse>>(`/surveys/${surveyId}/responses`, {
      method: "POST",
      token,
      body,
    });
  },

  // ===== Waitlist (customer) =====
  getWaitlists(// ← Danh sách waitlist của tôi: GET /waitlists?status (WAITING/OFFERED/ACCEPTED/CANCELED/EXPIRED).
    token: string,
    query?: Record<string, QueryValue> & {
      status?: "WAITING" | "OFFERED" | "ACCEPTED" | "CANCELED" | "EXPIRED";
    }
  ) {
    return request<ApiEnvelope<Waitlist[]>>("/waitlists", { token, query });
  },

  getWaitlist(token: string, id: string) {// ← Chi tiết 1 waitlist: GET /waitlists/:id.
    return request<ApiEnvelope<Waitlist>>(`/waitlists/${id}`, { token });
  },

  createWaitlist(// ← Đăng ký vào hàng chờ: POST /waitlists (khi không có slot trống).
    token: string,
    body: {
      garage_id: string;
      vehicle_id: string;
      service_package_id: string;
      add_on_service_ids?: string[];
      desired_start_time: string;
      note?: string;
    }
  ) {
    return request<ApiEnvelope<Waitlist>>("/waitlists", {
      method: "POST",
      token,
      body,
    });
  },

  acceptWaitlist(token: string, id: string) {// ← Chấp nhận slot được offer: PATCH /waitlists/:id/accept.
    return request<ApiEnvelope<Waitlist>>(`/waitlists/${id}/accept`, {
      method: "PATCH",
      token,
      body: {},
    });
  },

  cancelWaitlist(token: string, id: string, reason?: string) {// ← Hủy waitlist: PATCH /waitlists/:id/cancel (kèm lý do).
    return request<ApiEnvelope<Waitlist>>(`/waitlists/${id}/cancel`, {
      method: "PATCH",
      token,
      body: reason ? { reason } : {},
    });
  },

  // ===== Booking inspections =====
  getBookingInspections(token: string, bookingId: string) {// ← Danh sách inspection/checklist của booking: GET /bookings/:bookingId/inspections.
    return request<ApiEnvelope<BookingInspection[]>>(
      `/bookings/${bookingId}/inspections`,
      { token }
    );
  },

  // ===== Wash history =====
  claimWashHistory(token: string) {// ← Claim các lần rửa walk-in cũ vào tài khoản: POST /wash-histories/claim (sau khi đăng ký).
    return request<ApiEnvelope<WashHistoryClaimResult>>(
      "/wash-histories/claim",
      {
        method: "POST",
        token,
        body: {},
      }
    );
  },

  // ===== Garages (search/nearby) =====
  getNearbyGarages(query?: Record<string, QueryValue>) {// ← Garage gần vị trí hiện tại: GET /garages/nearby?lat&lng&radius_km.
    return request<ApiEnvelope<Garage[]>>("/garages/nearby", { query });
  },

  // ===== Service package add-ons =====
  getAddOnServices(query?: Record<string, QueryValue>) {// ← Danh sách dịch vụ bổ sung (addon): GET /service-packages?service_type=ADDON.
    return request<ApiEnvelope<ServicePackage[]>>("/service-packages", {
      query: { ...query, service_type: "ADDON" },
    });
  },

  // ===== Booking Handover (customer) =====
  getMyHandover(token: string, bookingId: string) {// ← Lấy biên bản bàn giao xe của booking: GET /bookings/:bookingId/handover.
    return request<ApiEnvelope<BookingHandover>>(
      `/bookings/${bookingId}/handover`,
      { token }
    );
  },

  acceptMyHandover(token: string, bookingId: string, note?: string) {// ← Khách đồng ý biên bản bàn giao: POST /bookings/:bookingId/handover/accept.
    return request<ApiEnvelope<BookingHandover>>(
      `/bookings/${bookingId}/handover/accept`,
      {
        method: "POST",
        token,
        body: note ? { note } : {},
      }
    );
  },

  reportHandoverIssue(// ← Báo cáo sự cố lúc nhận xe (trầy xước, hư hỏng…): POST /bookings/:bookingId/handover/report → tạo CustomerCase.
    token: string,
    bookingId: string,
    body: {
      category: string;
      description: string;
      damage_location?: string;
      desired_resolution?: string;
      discovered_at?: string;
      vehicle_received?: boolean;
      upload_ids?: string[];
    }
  ) {
    return request<ApiEnvelope<CustomerCaseDetailResponse>>(
      `/bookings/${bookingId}/handover/report`,
      {
        method: "POST",
        token,
        body,
      }
    );
  },

  // ===== Booking Incident (customer) =====
  getMyActiveBookingIncident(token: string, bookingId: string) {// ← Sự cố booking đang mở của tôi (nếu có): GET /bookings/:bookingId/incidents/active.
    return request<ApiEnvelope<BookingIncidentActiveResponse | null>>(
      `/bookings/${bookingId}/incidents/active`,
      { token }
    );
  },

  resolveMyBookingIncident(// ← Chọn hướng xử lý sự cố: PATCH /bookings/:bookingId/incidents/:incidentId/decision (reassign/reschedule/cancel).
    token: string,
    bookingId: string,
    incidentId: string,
    body: {
      decision:
        | "REASSIGN_AND_CONTINUE"
        | "RESCHEDULE_NEAREST"
        | "RESCHEDULE_CUSTOM"
        | "CANCEL_BY_GARAGE";
      new_start_time?: string;
      continuation_policy?: "RESUME_REMAINING" | "RESTART_CURRENT_ITEM";
      customer_note?: string;
    }
  ) {
    return request<ApiEnvelope<BookingIncident>>(
      `/bookings/${bookingId}/incidents/${incidentId}/decision`,
      {
        method: "PATCH",
        token,
        body,
      }
    );
  },

  // ===== Customer Case (extended) =====
  addCaseEvidence(// ← Đính kèm thêm bằng chứng (ảnh/file) vào case: POST /customer-cases/:caseId/evidence.
    token: string,
    caseId: string,
    uploadIds: string[]
  ) {
    return request<ApiEnvelope<CustomerCaseDetailResponse>>(
      `/customer-cases/${caseId}/evidence`,
      {
        method: "POST",
        token,
        body: { upload_ids: uploadIds },
      }
    );
  },

  postCaseMessage(// ← Gửi tin nhắn trong case (chat với staff): POST /customer-cases/:caseId/messages.
    token: string,
    caseId: string,
    body: { message: string; upload_ids?: string[] }
  ) {
    return request<ApiEnvelope<CustomerCaseDetailResponse>>(
      `/customer-cases/${caseId}/messages`,
      {
        method: "POST",
        token,
        body,
      }
    );
  },

  respondCaseResolution(// ← Chấp nhận / từ chối phương án xử lý của staff: PATCH /customer-cases/:caseId/resolution-response.
    token: string,
    caseId: string,
    body: { resolution_id: string; accepted: boolean; note?: string }
  ) {
    return request<ApiEnvelope<CustomerCaseDetailResponse>>(
      `/customer-cases/${caseId}/resolution-response`,
      {
        method: "PATCH",
        token,
        body,
      }
    );
  },

  reopenCase(token: string, caseId: string, reason: string) {// ← Mở lại case khi không hài lòng: POST /customer-cases/:caseId/reopen (kèm lý do).
    return request<ApiEnvelope<CustomerCaseDetailResponse>>(
      `/customer-cases/${caseId}/reopen`,
      {
        method: "POST",
        token,
        body: { reason },
      }
    );
  },
};
