import { useCallback, useMemo, useState } from "react";// ← Luồng Customer – Bước 11+12+13+14+15: Trang chi tiết booking (polling + thanh toán + review/survey)
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  RefreshControl,
  ScrollView,
  Share,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import {
  ArrowLeft,
  AlertTriangle,
  CalendarClock,
  CarFront,
  CheckCircle2,
  CircleCheck,
  CircleX,
  ClipboardList,
  Clock4,
  Coins,
  CreditCard,
  ExternalLink,
  Hash,
  Hourglass,
  Info,
  MapPin,
  PhoneCall,
  Receipt,
  RefreshCw,
  RotateCcw,
  Share2,
  ShieldCheck,
  Star,
  Truck,
  UsersRound,
  Wallet,
  Wrench,
  X,
  XCircle,
} from "lucide-react-native";
import ScreenState from "@/components/common/ScreenState";
import LoadingButton from "@/components/common/LoadingButton";
import { api, ApiError } from "@/lib/api";
import {
  formatCurrency,
  formatDateLabel,
  formatDateTime,
  formatDateTimeLong,
} from "@/lib/format";
import type {
  Booking,
  BookingHandover,
  BookingHandoverState,
  BookingIncident,
  BookingInspection,
  FeedbackRewardStatus,
  PaymentTransaction,
  WashHistory,
} from "@/lib/types";
import { useApp } from "@/providers/AppProvider";
import { usePolling } from "@/hooks/usePolling";

interface TimelineStep {
  id: string;
  label: string;
  description?: string;
  icon: React.ComponentType<{ size: number; color: string; strokeWidth: number }>;
  state: "done" | "current" | "pending";
  timestamp?: string;
}

const STATUS_LABELS: Record<string, { label: string; tone: string; palette: { bg: string; fg: string } }> = {
  PENDING: {
    label: "Chờ xác nhận",
    tone: "warning",
    palette: { bg: "#fef3c7", fg: "#a16207" },
  },
  CONFIRMED: {
    label: "Đã xác nhận",
    tone: "info",
    palette: { bg: "#dbe7fb", fg: "#1a5fd4" },
  },
  CHECKED_IN: {
    label: "Đã check-in",
    tone: "info",
    palette: { bg: "#ede9fe", fg: "#6d28d9" },
  },
  IN_PROGRESS: {
    label: "Đang thực hiện",
    tone: "active",
    palette: { bg: "#cffafe", fg: "#0e7490" },
  },
  COMPLETED: {
    label: "Hoàn thành",
    tone: "success",
    palette: { bg: "#dcfce7", fg: "#15803d" },
  },
  CANCELED: {
    label: "Đã hủy",
    tone: "danger",
    palette: { bg: "#fee2e2", fg: "#b91c1c" },
  },
  NO_SHOW: {
    label: "Không đến",
    tone: "muted",
    palette: { bg: "#f1f5f9", fg: "#475569" },
  },
};

function StatusBadge({ status }: { status: Booking["status"] }) {
  const entry = STATUS_LABELS[status] ?? STATUS_LABELS.PENDING;
  return (
    <View
      style={{ backgroundColor: entry.palette.bg }}
      className="self-start px-3 py-1 rounded-full"
    >
      <Text
        style={{ color: entry.palette.fg }}
        className="text-xs font-bold tracking-wide"
      >
        {entry.label}
      </Text>
    </View>
  );
}

function TimelineRow({ step, isLast }: { step: TimelineStep; isLast: boolean }) {
  const Icon = step.icon;
  const isDone = step.state === "done";
  const isCurrent = step.state === "current";
  const accentBg = isDone ? "#dcfce7" : isCurrent ? "#dbe7fb" : "#f1f5f9";
  const accentFg = isDone ? "#15803d" : isCurrent ? "#1a5fd4" : "#94a3b8";

  return (
    <View className="flex-row gap-3">
      <View className="items-center" style={{ width: 40 }}>
        <View
          className="w-10 h-10 rounded-full items-center justify-center"
          style={{ backgroundColor: accentBg }}
        >
          <Icon size={18} color={accentFg} strokeWidth={2.2} />
        </View>
        {!isLast ? (
          <View
            className="flex-1 w-0.5 my-1"
            style={{
              backgroundColor: isDone ? "#86efac" : "#e2e8f0",
              minHeight: 24,
            }}
          />
        ) : null}
      </View>
      <View className={`flex-1 ${isLast ? "pb-0" : "pb-5"}`}>
        <Text
          className={`text-sm font-semibold ${
            isDone || isCurrent ? "text-foreground" : "text-muted-foreground"
          }`}
        >
          {step.label}
        </Text>
        {step.description ? (
          <Text className="text-xs text-muted-foreground mt-0.5 leading-relaxed">
            {step.description}
          </Text>
        ) : null}
        {step.timestamp ? (
          <View className="flex-row items-center gap-1 mt-1">
            <Clock4 size={11} color="#7a8599" strokeWidth={2.2} />
            <Text className="text-[11px] text-muted-foreground">
              {formatDateTime(step.timestamp)}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

function buildTimelineSteps(// ← Bước 11+12+13+14: Build timeline 6 bước (placed → confirmed → checked_in → in_progress → completed → handover) dựa trên booking.status + handover.customer_response.
  booking: Booking,
  inspectionCount: number,
  wash: WashHistory | null,
  handover: BookingHandover | null
): TimelineStep[] {
  const steps: TimelineStep[] = [];
  const order = ["PENDING", "CONFIRMED", "CHECKED_IN", "IN_PROGRESS", "COMPLETED"];
  const currentIdx = order.indexOf(booking.status);

  // Step 1: Booking placed
  steps.push({
    id: "placed",
    label: "Đặt lịch thành công",
    description: `Mã booking: ${booking.id.slice(0, 8).toUpperCase()}`,
    icon: Receipt,
    state: currentIdx >= 0 ? "done" : "pending",
    timestamp: booking.start_time,
  });

  // Step 2: Confirmed by garage
  steps.push({
    id: "confirmed",
    label: "Garage xác nhận",
    description:
      booking.status === "CONFIRMED" || currentIdx >= 1
        ? "Đã được garage xác nhận"
        : "Đang chờ garage xác nhận",
    icon: ShieldCheck,
    state: currentIdx >= 1 ? "done" : currentIdx === 0 ? "current" : "pending",
  });

  // Step 3: Check-in
  steps.push({
    id: "checkin",
    label: "Check-in tại garage",
    description:
      booking.status === "CHECKED_IN" || currentIdx >= 2
        ? "Bạn đã đến garage"
        : "Đến garage đúng giờ hẹn",
    icon: MapPin,
    state: currentIdx >= 2 ? "done" : "pending",
  });

  // Step 4: Service in progress + inspection
  if (booking.status === "IN_PROGRESS" || currentIdx >= 3) {
    steps.push({
      id: "service",
      label: "Đang thực hiện dịch vụ",
      description:
        inspectionCount > 0
          ? `${inspectionCount} lượt kiểm tra đã ghi nhận`
          : "Đội ngũ garage đang xử lý xe của bạn",
      icon: Wrench,
      state: currentIdx >= 3 ? "done" : "current",
    });
  } else {
    steps.push({
      id: "service",
      label: "Thực hiện dịch vụ",
      description: "Bao gồm rửa xe, kiểm tra tình trạng và đánh bóng",
      icon: Wrench,
      state: "pending",
    });
  }

  // Step 5: Completed (service done)
  steps.push({
    id: "completed",
    label: "Hoàn thành dịch vụ",
    description:
      booking.status === "COMPLETED"
        ? "Garage đã hoàn tất kiểm tra, sẵn sàng bàn giao xe."
        : "Sau khi hoàn tất sẽ có thông báo",
    icon: CircleCheck,
    state: currentIdx >= 4 ? "done" : "pending",
    timestamp: wash?.service_completed_at,
  });

  // Step 6: Handover ready (chỉ hiển thị khi đã COMPLETED)
  if (currentIdx >= 4) {
    const handoverState: BookingHandoverState | null = handover?.state ?? null;
    const handoverDone = handoverState === "RELEASED";
    const handoverReady =
      handoverState === "READY_FOR_CUSTOMER" ||
      handoverState === "ON_HOLD";
    const handoverAccepted = handover?.customer_response === "ACCEPTED";

    let handoverLabel = "Bàn giao xe";
    let handoverDesc =
      "Garage chuẩn bị ảnh kiểm tra trước khi giao xe cho bạn.";
    let handoverStateValue: "done" | "current" | "pending" = "pending";

    if (handoverDone) {
      handoverLabel = "Hoàn tất bàn giao";
      handoverDesc = "Bạn đã nhận xe và thanh toán xong.";
      handoverStateValue = "done";
    } else if (handoverAccepted) {
      handoverLabel = "Đã xác nhận nhận xe";
      handoverDesc =
        "Bạn đã xác nhận. Garage sẽ hoàn tất thủ tục thanh toán.";
      handoverStateValue = "done";
    } else if (handoverReady) {
      handoverLabel = "Sẵn sàng nhận xe";
      handoverDesc = "Bấm để xem ảnh kiểm tra và xác nhận nhận xe.";
      handoverStateValue = "current";
    }

    steps.push({
      id: "handover",
      label: handoverLabel,
      description: handoverDesc,
      icon: Truck,
      state: handoverStateValue,
      timestamp: (handover?.released_at ?? handover?.accepted_at ?? handover?.ready_at) ?? undefined,
    });
  }

  // Step 7: Payment completed (final)
  const isPaid =
    booking.payment_status === "PAID" || booking.payment_status === "WAIVED";
  steps.push({
    id: "payment",
    label: "Thanh toán xong",
    description: isPaid
      ? "Cảm ơn bạn đã sử dụng Carivo."
      : "Chờ thanh toán để hoàn tất lịch hẹn.",
    icon: isPaid ? CheckCircle2 : CreditCard,
    state: isPaid ? "done" : "pending",
    timestamp: wash?.paid_at ?? booking.paid_at ?? undefined,
  });

  return steps;
}

export default function BookingDetailScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string }>();
  const bookingId = params.id;
  const { accessToken, isAuthenticated, isHydrated } = useApp();

  const [booking, setBooking] = useState<Booking | null>(null);
  const [inspections, setInspections] = useState<BookingInspection[]>([]);
  const [wash, setWash] = useState<WashHistory | null>(null);
  const [handover, setHandover] = useState<BookingHandover | null>(null);
  const [activeIncident, setActiveIncident] = useState<BookingIncident | null>(
    null
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [payosPayment, setPayosPayment] = useState<PaymentTransaction | null>(
    null
  );
  const [openingCheckout, setOpeningCheckout] = useState(false);
  const [cancellingPayment, setCancellingPayment] = useState(false);
  const [feedbackStatus, setFeedbackStatus] =
    useState<FeedbackRewardStatus | null>(null);

  const shouldPoll =
    booking != null &&
    (["PENDING", "CHECKED_IN", "IN_PROGRESS"].includes(booking.status) ||
      (payosPayment != null &&
        (payosPayment.status === "PENDING" ||
          payosPayment.status === "INITIATED" ||
          payosPayment.status === "CANCELING")));

  usePolling<Booking>({// ← Bước 11+12+14: Polling trạng thái booking 5–15s. Gọi GET /bookings/:id + GET /payments/bookings/:id/payos. Dừng khi status ra khỏi PENDING/CHECKED_IN/IN_PROGRESS hoặc PayOS không còn pending.
    enabled: Boolean(shouldPoll && accessToken && bookingId),
    intervalMs: 5000,
    maxIntervalMs: 15000,
    fetcher: async () => {
      if (!accessToken || !bookingId) {
        throw new Error("Missing token or bookingId");
      }
      const response = await api.getBooking(accessToken, bookingId);
      const latest = response.data;
      if (latest) setBooking(latest);
      // also refresh PayOS state when relevant
      if (payosPayment) {
        try {
          const payosResponse = await api.getPayosPayment(
            accessToken,
            bookingId
          );
          setPayosPayment(payosResponse.data?.payment ?? null);
        } catch {
          // ignore
        }
      }
      return latest;
    },
    stopWhen: (latest) =>
      !["PENDING", "CHECKED_IN", "IN_PROGRESS"].includes(latest.status) &&
      !(
        payosPayment != null &&
        (payosPayment.status === "PENDING" ||
          payosPayment.status === "INITIATED" ||
          payosPayment.status === "CANCELING")
      ),
    onError: () => {
      // silent — keep polling
    },
  });

  const loadData = useCallback(
    async (silent = false) => {
      if (!accessToken || !bookingId) return;

      if (!silent) setLoading(true);
      else setRefreshing(true);

      try {// ← Load song song: GET /bookings/:id + GET /bookings/:id/inspections + GET /wash-histories?booking_id + GET /payments/bookings/:id/payos + GET /feedback-rewards/status?booking_id=. Mỗi cái có .catch fallback null.
        const bookingResponse = await api.getBooking(accessToken, bookingId);
        const fetchedBooking = bookingResponse.data;
        setBooking(fetchedBooking);

        const [
          inspectionResponse,
          washListResponse,
          payosResponse,
          feedbackResponse,
        ] =
          await Promise.all([
            (api.getBookingInspections(accessToken, bookingId) as Promise<
              Awaited<ReturnType<typeof api.getBookingInspections>>
            >).catch(
              () =>
                ({
                  success: true,
                  data: [] as BookingInspection[],
                }) as Awaited<
                  ReturnType<typeof api.getBookingInspections>
                >
            ),
            api.getWashHistories(accessToken, { booking_id: bookingId }).catch(
              () =>
                ({
                  success: true,
                  data: [] as WashHistory[],
                }) as Awaited<
                  ReturnType<typeof api.getWashHistories>
                >
            ),
            api.getPayosPayment(accessToken, bookingId).catch(() => null),
            fetchedBooking?.status === "COMPLETED"
              ? api
                  .getFeedbackRewardStatus(accessToken, bookingId)
                  .catch(() => null)
              : Promise.resolve(null),
          ]);

        setInspections(inspectionResponse.data ?? []);
        const washData = (washListResponse.data ?? [])[0] ?? null;
        setWash(washData);

        const payosData = payosResponse?.data?.payment ?? null;
        setPayosPayment(payosData);
        setFeedbackStatus(feedbackResponse?.data ?? null);

        // Handover chỉ có khi booking đã COMPLETED — gọi riêng để 404 không chặn flow
        if (fetchedBooking?.status === "COMPLETED") {
          try {
            const handoverResponse = await api.getMyHandover(// ← Bước 13: GET /bookings/:id/handover (chỉ khi COMPLETED). 404 = chưa sẵn sàng → set null, không chặn flow.
              accessToken,
              bookingId
            );
            setHandover(handoverResponse.data ?? null);
          } catch (err) {
            if (err instanceof ApiError && err.status !== 404) {
              console.warn("Failed to load handover", err.message);
            }
            setHandover(null);
          }
        } else {
          setHandover(null);
        }

        // Incident active (chỉ khi booking đang IN_PROGRESS / CONFIRMED / CHECKED_IN)
        if (
          fetchedBooking?.operation_status === "AWAITING_CUSTOMER_DECISION"
        ) {
          try {
            const incidentResponse = await api.getMyActiveBookingIncident(
              accessToken,
              bookingId
            );
            setActiveIncident(incidentResponse.data?.incident ?? null);
          } catch (err) {
            if (err instanceof ApiError && err.status !== 404) {
              console.warn("Failed to load incident", err.message);
            }
            setActiveIncident(null);
          }
        } else {
          setActiveIncident(null);
        }
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) {
          setBooking(null);
          return;
        }
        const message =
          error instanceof ApiError
            ? error.message
            : "Không thể tải chi tiết lịch hẹn.";
        Alert.alert("Lỗi", message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [accessToken, bookingId]
  );

  // Auto-reload when screen regains focus (e.g. returned from payment-success)
  useFocusEffect(
    useCallback(() => {
      if (isHydrated && isAuthenticated && bookingId) {
        void loadData(true);
      }
    }, [isHydrated, isAuthenticated, bookingId, loadData])
  );

  const handleCancel = () => {
    if (!booking) return;
    Alert.alert(
      "Hủy lịch hẹn",
      "Bạn có chắc muốn hủy lịch này? Hành động không thể hoàn tác.",
      [
        { text: "Không", style: "cancel" },
        {
          text: "Hủy lịch",
          style: "destructive",
          onPress: async () => {
            setCancelling(true);
            try {
              if (!accessToken || !booking) return;
              await api.cancelBooking(// ← Hủy booking: PATCH /bookings/:id/cancel (kèm reason). Sau đó reload.
                accessToken,
                booking.id,
                "Khách hủy t� app"
              );
              await loadData(true);
              Alert.alert("Thành công", "Đã hủy lịch hẹn.");
            } catch (error) {
              const message =
                error instanceof ApiError
                  ? error.message
                  : "Không thể hủy lịch.";
              Alert.alert("Lỗi", message);
            } finally {
              setCancelling(false);
            }
          },
        },
      ]
    );
  };

  const handleRebook = () => {
    router.push({
      pathname: "/(tabs)/booking",
      params: {
        garageId: booking?.garage_id,
        servicePackageId: booking?.service_package_id,
        vehicleId: booking?.vehicle_id ?? undefined,
      },
    });
  };

  const handleOpenSurvey = () => {
    if (!booking) return;
    router.push({
      pathname: "/survey-response",
      params: { bookingId: booking.id },
    });
  };

  const handleOpenReview = () => {
    if (!booking) return;
    router.push({
      pathname: "/review/[bookingId]",
      params: { bookingId: booking.id },
    });
  };

  const handleShare = async () => {
    if (!booking) return;
    const shortId = booking.id.slice(0, 8).toUpperCase();
    const garageName = booking.garage?.name ?? "Garage";
    const serviceName =
      booking.service_package?.name ?? "Dịch vụ rửa xe";
    const startTimeText = booking.start_time
      ? formatDateTime(booking.start_time)
      : "—";
    const totalText = formatCurrency(
      booking.final_price ?? booking.original_price ?? 0
    );
    const vehiclePlate = booking.vehicle?.raw_license_plate
      ? ` • Biển số: ${booking.vehicle.raw_license_plate}`
      : "";

    const shareTitle = `Lịch hẹn Carivo #${shortId}`;
    const shareMessage = [
      `🚗 Lịch hẹn rửa xe Carivo`,
      `Mã: ${shortId}`,
      `Garage: ${garageName}`,
      `Dịch vụ: ${serviceName}`,
      `Thời gian: ${startTimeText}${vehiclePlate}`,
      `Tổng: ${totalText}`,
      ``,
      `Mở app Carivo để xem chi tiết.`,
    ].join("\n");

    try {
      await Share.share(
        {
          title: shareTitle,
          message: shareMessage,
        },
        { dialogTitle: shareTitle }
      );
    } catch {
      // user cancelled
    }
  };

  const handlePayNow = async () => {// ← Bước 14: Thanh toán PayOS. Gọi POST /payments/bookings/:id/payos → lấy checkout_url → mở Linking.openURL → redirect /payment-success với paymentMethod=PAYOS, pending=1.
    if (!accessToken || !booking) return;
    setOpeningCheckout(true);
    try {
      const paymentResponse = await api.createPayosPayment(
        accessToken,
        booking.id
      );
      const checkoutUrl = paymentResponse.data?.payment?.checkout_url;
      if (!checkoutUrl) {
        Alert.alert(
          "Không có liên kết thanh toán",
          "Vui lòng thử lại sau ít phút."
        );
        return;
      }
      const supported = await Linking.canOpenURL(checkoutUrl);
      if (!supported) {
        Alert.alert(
          "Không thể mở liên kết",
          "Thiết bị không hỗ trợ mở liên kết thanh toán."
        );
        return;
      }
      await Linking.openURL(checkoutUrl);
      router.push({
        pathname: "/payment-success",
        params: {
          bookingId: booking.id,
          total: String(booking.final_price ?? booking.original_price ?? 0),
          paymentMethod: "PAYOS",
          pending: "1",
          garageName: booking.garage?.name,
          serviceName: booking.service_package?.name,
          startTime: booking.start_time,
          vehiclePlate: booking.vehicle?.raw_license_plate,
        },
      });
    } catch (error) {
      const message =
        error instanceof ApiError
          ? error.message
          : "Không thể khởi tạo thanh toán.";
      Alert.alert("Lỗi thanh toán", message);
    } finally {
      setOpeningCheckout(false);
    }
  };

  const handleCancelPayos = () => {
    if (!accessToken || !payosPayment) return;
    Alert.alert(
      "Hủy thanh toán PayOS",
      "Bạn có chắc muốn hủy giao dịch PayOS đang chờ? Bạn có thể tạo lại liên kết thanh toán sau.",
      [
        { text: "Không", style: "cancel" },
        {
          text: "Hủy thanh toán",
          style: "destructive",
          onPress: async () => {
            setCancellingPayment(true);
            try {
              await api.cancelPayosPayment(
                accessToken,
                payosPayment.id,
                "Customer hủy từ app"
              );
              await loadData(true);
              Alert.alert("Thành công", "Đã hủy giao dịch PayOS.");
            } catch (error) {
              const message =
                error instanceof ApiError
                  ? error.message
                  : "Không thể hủy thanh toán.";
              Alert.alert("Lỗi", message);
            } finally {
              setCancellingPayment(false);
            }
          },
        },
      ]
    );
  };

  const handleChooseCash = () => {// ← Bước 14: Chọn tiền mặt tại garage. Chỉ hiển thị Alert hướng dẫn (không gọi API — staff sẽ xác nhận đã thu tiền).
    Alert.alert(
      "Thanh toán tiền mặt tại garage",
      "Vui lòng thanh toán trực tiếp với nhân viên garage. Trạng thái sẽ được cập nhật sau khi nhân viên xác nhận đã thu tiền."
    );
  };

  const timelineSteps = useMemo(
    () =>
      booking
        ? buildTimelineSteps(booking, inspections.length, wash, handover)
        : [],
    [booking, inspections.length, wash, handover]
  );

  const canCancel =
    booking && (booking.status === "PENDING" || booking.status === "CONFIRMED");
  const canRebook = booking && booking.status === "COMPLETED";
  const canSurvey =
    booking &&
    booking.status === "COMPLETED" &&
    (feedbackStatus
      ? feedbackStatus.eligible_context && !feedbackStatus.survey.completed
        && feedbackStatus.survey.response_window_open !== false
      : true);
  const canReview =
    booking &&
    booking.status === "COMPLETED" &&
    (booking.payment_status === "PAID" || booking.payment_status === "WAIVED") &&
    (feedbackStatus
      ? feedbackStatus.eligible_context &&
        !feedbackStatus.review.completed &&
        feedbackStatus.review.response_window_open !== false
      : true);
  const isPayosPending =
    payosPayment &&
    (payosPayment.status === "PENDING" ||
      payosPayment.status === "INITIATED" ||
      payosPayment.status === "CANCELING");
  const handoverRequiresPayment =
    handover != null &&
    handover.state === "READY_FOR_CUSTOMER" &&
    handover.customer_response === "ACCEPTED";
  const canChoosePayment =// ← Bước 14: Điều kiện mở nút thanh toán: COMPLETED + UNPAID + handover READY_FOR_CUSTOMER + customer_response ACCEPTED + !payosPending.
    booking &&
    booking.status === "COMPLETED" &&
    booking.payment_status === "UNPAID" &&
    handoverRequiresPayment &&
    !isPayosPending;
  const canCancelPayos =
    booking &&
    booking.status === "COMPLETED" &&
    payosPayment != null &&
    (payosPayment.status === "PENDING" ||
      payosPayment.status === "CANCELING");
  const showIncidentBanner =
    booking != null &&
    booking.operation_status === "AWAITING_CUSTOMER_DECISION" &&
    activeIncident != null;
  const showHandoverCta =
    booking != null &&
    booking.status === "COMPLETED" &&
    handover != null &&
    handover.state !== "RELEASED" &&
    handover.customer_response !== "ACCEPTED";
  const handleOpenHandover = () => {
    if (!booking) return;
    router.push({
      pathname: "/booking/handover/[id]",
      params: { id: booking.id },
    });
  };

  const handleOpenIncidentDecision = () => {
    if (!booking) return;
    router.push({
      pathname: "/booking/incident/[id]",
      params: { id: booking.id },
    });
  };

  if (!isHydrated || loading) {
    return (
      <SafeAreaView className="flex-1 bg-background">
        <ScreenState loading title="Đang tải chi tiết" description="Vui lòng chờ" />
      </SafeAreaView>
    );
  }

  if (!isAuthenticated) {
    return (
      <SafeAreaView className="flex-1 bg-background">
        <ScreenState
          title="Phiên đăng nhập đã hết"
          description="Vui lòng đăng nhập để xem chi tiết."
          actionLabel="Đăng nhập"
          onAction={() => router.push("/login")}
        />
      </SafeAreaView>
    );
  }

  if (!booking) {
    return (
      <SafeAreaView className="flex-1 bg-background">
        <View className="px-4 pt-3 pb-4 flex-row items-center">
          <TouchableOpacity
            onPress={() => router.back()}
            className="w-10 h-10 rounded-full bg-card items-center justify-center"
          >
            <ArrowLeft size={20} color="#1a1a1a" strokeWidth={2.2} />
          </TouchableOpacity>
        </View>
        <ScreenState
          title="Không tìm thấy"
          description="Lịch hẹn này có thể đã bị xoá hoặc không thuộc tài khoản của bạn."
          actionLabel="Quay lại"
          onAction={() => router.back()}
        />
      </SafeAreaView>
    );
  }

  const serviceName =
    booking.service_package?.name ?? booking.service_package_id;
  const garageName = booking.garage?.name ?? booking.garage_id;
  const shortId = booking.id.slice(0, 8).toUpperCase();
  const currentItemStatuses = [
    "IN_PROGRESS",
    "PAUSED",
    "AWAITING_CONFIRMATION",
    "WAITING_RESOURCE",
  ];
  const bookingItems = booking.booking_items ?? [];
  const currentServiceItems = bookingItems.filter((item) =>
    currentItemStatuses.includes(item.status ?? "")
  );
  const visibleServiceItems =
    currentServiceItems.length > 0
      ? currentServiceItems
      : ["CHECKED_IN", "IN_PROGRESS"].includes(booking.status)
        ? bookingItems.filter((item) => item.status === "PENDING")
        : [];
  const visibleAssignedStaff = visibleServiceItems.flatMap((item) => [
    ...(item.assigned_execution_staff ?? [])
      .filter((assignment) => !assignment.released_at)
      .map((assignment) => ({
        key: `${item.item_key}-wash-${assignment.staff_profile_id ?? assignment.user_id}`,
        fullName:
          assignment.user?.full_name ??
          assignment.staff_profile?.user?.full_name ??
          "Nhân viên garage",
        responsibility: "Vận hành rửa",
        itemName: item.name_snapshot ?? "Dịch vụ rửa xe",
        staffCode: assignment.staff_profile?.staff_code ?? null,
        washBay: booking.wash_bay,
      })),
    ...(item.assigned_care_staff ?? [])
      .filter((assignment) => !assignment.released_at)
      .map((assignment) => ({
        key: `${item.item_key}-care-${assignment.staff_profile_id ?? assignment.user_id}`,
        fullName:
          assignment.user?.full_name ??
          assignment.staff_profile?.user?.full_name ??
          "Nhân viên garage",
        responsibility: "Chăm sóc xe",
        itemName: item.name_snapshot ?? "Dịch vụ chăm sóc xe",
        staffCode: assignment.staff_profile?.staff_code ?? null,
        washBay: null,
      })),
  ]);

  return (
    <SafeAreaView className="flex-1 bg-background" edges={["top", "bottom"]}>
      <ScrollView
        contentContainerStyle={{ paddingBottom: 32 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => loadData(true)}
          />
        }
      >
        {/* Header */}
        <View className="px-4 pt-3 pb-4 flex-row items-center justify-between">
          <TouchableOpacity
            onPress={() => router.back()}
            className="w-10 h-10 rounded-full bg-card items-center justify-center"
          >
            <ArrowLeft size={20} color="#1a1a1a" strokeWidth={2.2} />
          </TouchableOpacity>
          <Text className="text-base font-bold text-foreground">
            Chi tiết lịch hẹn
          </Text>
          <View className="flex-row items-center gap-2">
            {booking ? (
              <TouchableOpacity
                onPress={handleShare}
                className="w-10 h-10 rounded-full bg-card items-center justify-center"
                accessibilityLabel="Chia sẻ lịch hẹn"
              >
                <Share2 size={18} color="#1a1a1a" strokeWidth={2.2} />
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity
              onPress={() => loadData(true)}
              className="w-10 h-10 rounded-full bg-card items-center justify-center"
              accessibilityLabel="Tải lại"
            >
              <RefreshCw size={18} color="#1a1a1a" strokeWidth={2.2} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Hero */}
        <View className="mx-4 rounded-3xl bg-card p-5">
          <View className="flex-row items-start justify-between gap-3">
            <View className="flex-1">
              <Text className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold">
                Dịch vụ
              </Text>
              <Text className="text-lg font-bold text-foreground mt-1">
                {serviceName}
              </Text>
            </View>
            <StatusBadge status={booking.status} />
          </View>

          <View className="h-px bg-border my-4" />

          <View className="gap-3">
            <View className="flex-row items-center gap-3">
              <View className="w-9 h-9 rounded-lg bg-secondary items-center justify-center">
                <MapPin size={16} color="#1a5fd4" strokeWidth={2.2} />
              </View>
              <View className="flex-1">
                <Text className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                  Garage
                </Text>
                <Text className="text-sm font-semibold text-foreground">
                  {garageName}
                </Text>
                {booking.garage?.address ? (
                  <Text
                    className="text-[11px] text-muted-foreground mt-0.5"
                    numberOfLines={2}
                  >
                    {booking.garage.address}
                  </Text>
                ) : null}
              </View>
            </View>

            <View className="flex-row items-center gap-3">
              <View className="w-9 h-9 rounded-lg bg-secondary items-center justify-center">
                <CalendarClock size={16} color="#1a5fd4" strokeWidth={2.2} />
              </View>
              <View className="flex-1">
                <Text className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                  Bắt đầu
                </Text>
                <Text className="text-sm font-semibold text-foreground">
                  {formatDateTimeLong(booking.start_time)}
                </Text>
                {booking.end_time ? (
                  <Text className="text-[11px] text-muted-foreground mt-0.5">
                    Dự kiến kết thúc: {formatDateTime(booking.end_time)}
                  </Text>
                ) : null}
              </View>
            </View>

            {booking.vehicle ? (
              <View className="flex-row items-center gap-3">
                <View className="w-9 h-9 rounded-lg bg-secondary items-center justify-center">
                  <CarFront size={16} color="#1a5fd4" strokeWidth={2.2} />
                </View>
                <View className="flex-1">
                  <Text className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                    Phương tiện
                  </Text>
                  <Text className="text-sm font-semibold text-foreground">
                    {booking.vehicle.raw_license_plate}
                  </Text>
                  <Text className="text-[11px] text-muted-foreground mt-0.5">
                    {[
                      booking.vehicle.brand,
                      booking.vehicle.model,
                      booking.vehicle.color,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                </View>
              </View>
            ) : null}

            <View className="flex-row items-center gap-3">
              <View className="w-9 h-9 rounded-lg bg-secondary items-center justify-center">
                <Hash size={16} color="#1a5fd4" strokeWidth={2.2} />
              </View>
              <View className="flex-1">
                <Text className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                  Mã booking
                </Text>
                <Text
                  className="text-sm font-bold text-primary tracking-wider"
                  style={{ letterSpacing: 1.5 }}
                >
                  {shortId}
                </Text>
              </View>
            </View>
          </View>
        </View>

        {/* Timeline */}
        <View className="mx-4 mt-4 rounded-3xl bg-card p-5">
          <View className="flex-row items-center gap-2 mb-4">
            <ClipboardList size={18} color="#1a5fd4" strokeWidth={2.2} />
            <Text className="text-base font-bold text-foreground">
              Tiến trình dịch vụ
            </Text>
          </View>
          {timelineSteps.map((step, idx) => (
            <TimelineRow
              key={step.id}
              step={step}
              isLast={idx === timelineSteps.length - 1}
            />
          ))}
        </View>

        {visibleAssignedStaff.length > 0 ? (
          <View className="mx-4 mt-4 rounded-3xl bg-card p-5">
            <View className="flex-row items-center gap-2 mb-4">
              <UsersRound size={18} color="#1a5fd4" strokeWidth={2.2} />
              <Text className="text-base font-bold text-foreground">
                Nhân sự đang phụ trách
              </Text>
            </View>

            <View className="gap-3">
              {visibleAssignedStaff.map((staff) => (
                <View
                  key={staff.key}
                  className="rounded-2xl bg-secondary/60 px-4 py-3"
                >
                  <Text className="text-sm font-bold text-foreground">
                    {staff.fullName}
                  </Text>
                  <Text className="text-xs text-primary font-semibold mt-1">
                    {staff.responsibility}
                    {staff.staffCode ? ` · ${staff.staffCode}` : ""}
                  </Text>
                  <Text className="text-xs text-muted-foreground mt-1">
                    Hạng mục: {staff.itemName}
                  </Text>
                  {staff.washBay ? (
                    <Text className="text-xs text-muted-foreground mt-1">
                      Buồng rửa: {staff.washBay.name ?? "Chưa cập nhật"}
                      {staff.washBay.bay_code
                        ? ` · ${staff.washBay.bay_code}`
                        : ""}
                    </Text>
                  ) : null}
                </View>
              ))}
            </View>

            {booking.garage?.phone ? (
              <TouchableOpacity
                onPress={() =>
                  Linking.openURL(`tel:${booking.garage?.phone ?? ""}`)
                }
                className="mt-4 h-11 rounded-xl bg-primary flex-row items-center justify-center gap-2"
                accessibilityRole="button"
                accessibilityLabel="Gọi số điện thoại chính thức của garage"
              >
                <PhoneCall size={17} color="#ffffff" strokeWidth={2.3} />
                <Text className="text-sm font-bold text-primary-foreground">
                  Liên hệ garage
                </Text>
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}

        {/* Payment summary */}
        <View className="mx-4 mt-4 rounded-3xl bg-card p-5">
          <View className="flex-row items-center gap-2 mb-4">
            <Receipt size={18} color="#1a5fd4" strokeWidth={2.2} />
            <Text className="text-base font-bold text-foreground">
              Chi tiết thanh toán
            </Text>
          </View>

          <View className="gap-2.5">
            <View className="flex-row items-center justify-between">
              <Text className="text-sm text-muted-foreground">
                Giá gốc
              </Text>
              <Text className="text-sm font-medium text-foreground">
                {formatCurrency(booking.original_price)}
              </Text>
            </View>
            {booking.discount_amount && booking.discount_amount > 0 ? (
              <View className="flex-row items-center justify-between">
                <Text className="text-sm text-muted-foreground">
                  Giảm giá (promo)
                </Text>
                <Text className="text-sm font-medium text-emerald-600">
                  −{formatCurrency(booking.discount_amount)}
                </Text>
              </View>
            ) : null}
            {booking.used_points && booking.used_points > 0 ? (
              <View className="flex-row items-center justify-between">
                <Text className="text-sm text-muted-foreground">
                  Điểm đã dùng
                </Text>
                <Text className="text-sm font-medium text-amber-700">
                  −{booking.used_points} điểm
                </Text>
              </View>
            ) : null}
            {booking.voucher_discount_amount &&
            booking.voucher_discount_amount > 0 ? (
              <View className="flex-row items-center justify-between">
                <Text className="text-sm text-muted-foreground">
                  Giảm giá voucher
                </Text>
                <Text className="text-sm font-medium text-emerald-600">
                  −{formatCurrency(booking.voucher_discount_amount)}
                </Text>
              </View>
            ) : null}
            <View className="h-px bg-border my-1" />
            <View className="flex-row items-center justify-between">
              <Text className="text-sm font-semibold text-foreground">
                Thành tiền
              </Text>
              <Text className="text-lg font-bold text-primary">
                {formatCurrency(
                  booking.final_price ?? booking.original_price
                )}
              </Text>
            </View>
            {wash?.payment_method ? (
              <View className="flex-row items-center justify-between mt-1">
                <View className="flex-row items-center gap-1.5">
                  <CreditCard size={13} color="#7a8599" strokeWidth={2.2} />
                  <Text className="text-xs text-muted-foreground">
                    Phương thức
                  </Text>
                </View>
                <Text className="text-xs font-semibold text-foreground">
                  {wash.payment_method}
                </Text>
              </View>
            ) : null}
            {wash?.paid_at ? (
              <View className="flex-row items-center justify-between">
                <View className="flex-row items-center gap-1.5">
                  <Clock4 size={13} color="#7a8599" strokeWidth={2.2} />
                  <Text className="text-xs text-muted-foreground">
                    Thanh toán lúc
                  </Text>
                </View>
                <Text className="text-xs font-medium text-foreground">
                  {formatDateTime(wash.paid_at)}
                </Text>
              </View>
            ) : null}
            {typeof booking.earned_points === "number" &&
            booking.earned_points > 0 ? (
              <View className="mt-2 rounded-xl bg-amber-50 p-3 flex-row items-center gap-2.5">
                <Coins size={18} color="#a16207" strokeWidth={2.4} />
                <View className="flex-1">
                  <Text className="text-xs font-semibold text-amber-800">
                    Điểm thưởng tích lũy
                  </Text>
                  <Text className="text-[11px] text-amber-700 mt-0.5">
                    Hoàn thành dịch vụ giúp tích lũy điểm thưởng.
                  </Text>
                </View>
                <Text className="text-base font-bold text-amber-700">
                  +{booking.earned_points}
                </Text>
              </View>
            ) : null}
            {booking.promotion ? (
              <View className="flex-row items-center justify-between mt-1">
                <Text className="text-xs text-muted-foreground">
                  Mã khuyến mãi
                </Text>
                <Text className="text-xs font-bold text-primary uppercase">
                  {booking.promotion.code}
                </Text>
              </View>
            ) : null}
            {booking.customer_voucher ? (
              <View className="flex-row items-center justify-between mt-1">
                <Text className="text-xs text-muted-foreground">
                  Mã voucher
                </Text>
                <Text className="text-xs font-bold text-primary uppercase">
                  {booking.customer_voucher.code ?? "Đã áp dụng"}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        {/* Inspection report */}
        {inspections.length > 0 ? (
          <View className="mx-4 mt-4 rounded-3xl bg-card p-5">
            <View className="flex-row items-center gap-2 mb-4">
              <Wrench size={18} color="#1a5fd4" strokeWidth={2.2} />
              <Text className="text-base font-bold text-foreground">
                Báo cáo kiểm tra ({inspections.length})
              </Text>
            </View>
            {inspections.map((report, idx) => (
              <View
                key={report.id}
                className={`rounded-2xl border border-border p-3 ${
                  idx > 0 ? "mt-3" : ""
                }`}
              >
                <View className="flex-row items-center justify-between">
                  <Text className="text-xs font-bold text-foreground">
                    Lượt #{idx + 1}
                  </Text>
                  <Text className="text-[11px] text-muted-foreground">
                    {formatDateTime(report.created_at)}
                  </Text>
                </View>
                {report.vehicle_condition ? (
                  <View className="flex-row items-start gap-1.5 mt-2">
                    <Info size={12} color="#7a8599" strokeWidth={2.2} />
                    <Text className="flex-1 text-xs text-foreground leading-relaxed">
                      {report.vehicle_condition}
                    </Text>
                  </View>
                ) : null}
                {report.notes ? (
                  <Text className="text-[11px] text-muted-foreground mt-2 italic">
                    "{report.notes}"
                  </Text>
                ) : null}
                {report.inspection_images &&
                report.inspection_images.length > 0 ? (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 8, marginTop: 10 }}
                  >
                    {report.inspection_images.map((uri, imageIdx) => (
                      <Image
                        key={imageIdx}
                        source={{ uri }}
                        className="w-20 h-20 rounded-lg"
                        resizeMode="cover"
                      />
                    ))}
                  </ScrollView>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}

        {booking.status === "PENDING" ? (
          <View className="mx-4 mt-4 rounded-2xl bg-amber-50 border border-amber-200 p-4 flex-row gap-3">
            <Hourglass size={20} color="#a16207" strokeWidth={2.4} />
            <View className="flex-1">
              <Text className="text-sm font-bold text-amber-800">
                Đang chờ staff xác nhận
              </Text>
              <Text className="text-xs text-amber-700 mt-1 leading-5">
                Lịch hẹn của bạn đang được garage xem xét. Bạn sẽ nhận được
                thông báo khi staff xác nhận lịch hẹn này.
              </Text>
            </View>
          </View>
        ) : null}

        {/* Incident banner — yêu cầu khách quyết định */}
        {showIncidentBanner && activeIncident ? (
          <TouchableOpacity
            activeOpacity={0.9}
            onPress={handleOpenIncidentDecision}
            className="mx-4 mt-4 rounded-2xl bg-red-50 border-2 border-red-200 p-4 flex-row gap-3"
          >
            <AlertTriangle size={20} color="#b91c1c" strokeWidth={2.4} />
            <View className="flex-1">
              <Text className="text-sm font-bold text-red-700">
                Garage cần bạn quyết định
              </Text>
              <Text className="text-xs text-red-700 mt-1 leading-5">
                {activeIncident.incident_type === "WASH_BAY_FAILURE"
                  ? "Wash bay gặp sự cố, garage cần bạn chọn phương án xử lý."
                  : activeIncident.incident_type === "STAFF_UNAVAILABLE"
                    ? "Nhân viên phụ trách không sẵn sàng, garage cần bạn chọn phương án xử lý."
                    : "Garage gặp sự cố và cần bạn quyết định cách xử lý."}
              </Text>
              <View className="flex-row items-center gap-1 mt-2">
                <Text className="text-xs font-bold text-red-700">
                  Bấm để chọn phương án
                </Text>
                <ExternalLink size={12} color="#b91c1c" strokeWidth={2.4} />
              </View>
            </View>
          </TouchableOpacity>
        ) : null}

        {/* Handover banner — xe đã sẵn sàng bàn giao */}
        {showHandoverCta ? (
          <TouchableOpacity
            activeOpacity={0.9}
            onPress={handleOpenHandover}
            className="mx-4 mt-4 rounded-2xl bg-blue-50 border-2 border-blue-200 p-4 flex-row gap-3"
          >
            <Truck size={20} color="#1a5fd4" strokeWidth={2.4} />
            <View className="flex-1">
              <Text className="text-sm font-bold text-blue-800">
                Xe của bạn đã sẵn sàng
              </Text>
              <Text className="text-xs text-blue-700 mt-1 leading-5">
                Garage đã hoàn tất rửa xe và kiểm tra. Vui lòng đến garage để
                xem ảnh kiểm tra và xác nhận nhận xe.
              </Text>
              <View className="flex-row items-center gap-1 mt-2">
                <Text className="text-xs font-bold text-blue-800">
                  Bấm để xem chi tiết
                </Text>
                <ExternalLink size={12} color="#1a5fd4" strokeWidth={2.4} />
              </View>
            </View>
          </TouchableOpacity>
        ) : null}

        {/* Handover đã accept — thông báo đã xác nhận */}
        {handoverRequiresPayment &&
        (booking.payment_status === "PAID" ||
          booking.payment_status === "WAIVED") ? (
          <View className="mx-4 mt-4 rounded-2xl bg-emerald-50 border border-emerald-200 p-4 flex-row gap-3">
            <CheckCircle2 size={20} color="#15803d" strokeWidth={2.4} />
            <View className="flex-1">
              <Text className="text-sm font-bold text-emerald-800">
                Đã hoàn tất bàn giao và thanh toán
              </Text>
              <Text className="text-xs text-emerald-700 mt-1 leading-5">
                Cảm ơn bạn đã xác nhận nhận xe và hoàn tất nghĩa vụ thanh toán.
              </Text>
            </View>
          </View>
        ) : null}

        {/* Payment banner for UNPAID completed bookings */}
        {canChoosePayment ? (
          <View className="mx-4 mt-4 rounded-2xl bg-amber-50 border border-amber-200 p-4 flex-row gap-3">
            <AlertTriangle size={20} color="#a16207" strokeWidth={2.4} />
            <View className="flex-1">
              <Text className="text-sm font-bold text-amber-800">
                Lịch hẹn chưa được thanh toán
              </Text>
              <Text className="text-xs text-amber-700 mt-1 leading-5">
                Garage đã hoàn tất dịch vụ. Vui lòng thanh toán{" "}
                {formatCurrency(
                  booking.final_price ?? booking.original_price ?? 0
                )}{" "}
                để hoàn tất.
              </Text>
            </View>
          </View>
        ) : null}

        {isPayosPending && booking ? (
          <View className="mx-4 mt-4 rounded-2xl bg-blue-50 border border-blue-200 p-4 gap-2">
            <View className="flex-row items-center gap-2">
              <CreditCard size={18} color="#1a5fd4" strokeWidth={2.4} />
              <Text className="text-sm font-bold text-blue-800">
                Thanh toán đang chờ xử lý
              </Text>
            </View>
            <Text className="text-xs text-blue-700 leading-5">
              Hệ thống đang chờ PayOS xác nhận giao dịch của bạn. Trạng thái
              sẽ tự cập nhật khi hoàn tất — bạn có thể hủy giao dịch này bên
              dưới nếu cần.
            </Text>
            <View className="flex-row items-center justify-between">
              <Text className="text-xs text-blue-700">Mã giao dịch</Text>
              <Text className="text-xs font-bold text-blue-900">
                #{payosPayment?.order_code}
              </Text>
            </View>
            <View className="flex-row items-center justify-between">
              <Text className="text-xs text-blue-700">Số tiền</Text>
              <Text className="text-xs font-bold text-blue-900">
                {formatCurrency(payosPayment?.amount ?? 0)}
              </Text>
            </View>
            {payosPayment?.expires_at ? (
              <View className="flex-row items-center justify-between">
                <Text className="text-xs text-blue-700">Hết hạn</Text>
                <Text className="text-xs font-medium text-blue-900">
                  {formatDateTime(payosPayment.expires_at)}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}

        {/* Actions */}
        <View className="px-4 mt-6 gap-3">
          {showIncidentBanner ? (
            <LoadingButton
              title="Xử lý sự cố ngay"
              onPress={handleOpenIncidentDecision}
              variant="danger"
              icon={AlertTriangle}
            />
          ) : null}

          {showHandoverCta ? (
            <LoadingButton
              title="Xem chi tiết bàn giao xe"
              onPress={handleOpenHandover}
              variant="primary"
              icon={Truck}
              className="shadow-lg shadow-primary/30"
            />
          ) : handover &&
            handover.state === "READY_FOR_CUSTOMER" &&
            handover.customer_response === "ACCEPTED" ? (
            <TouchableOpacity
              onPress={handleOpenHandover}
              activeOpacity={0.85}
              className="rounded-2xl bg-card border border-border py-3.5 flex-row items-center justify-center gap-2"
            >
              <Info size={16} color="#1a5fd4" strokeWidth={2.2} />
              <Text className="text-primary font-semibold text-sm">
                Xem chi tiết bàn giao
              </Text>
              <ExternalLink size={14} color="#1a5fd4" strokeWidth={2.4} />
            </TouchableOpacity>
          ) : null}

          {canChoosePayment ? (
            <>
              <LoadingButton
                title="Thanh toán ngay qua PayOS"
                onPress={handlePayNow}
                loading={openingCheckout}
                loadingTitle="Đang mở PayOS..."
                variant="primary"
                icon={CreditCard}
                className="shadow-lg shadow-primary/30"
              />
              <LoadingButton
                title="Thanh toán tiền mặt tại garage"
                onPress={handleChooseCash}
                variant="secondary"
                icon={Wallet}
              />
            </>
          ) : null}

          {canCancelPayos ? (
            <LoadingButton
              title="Hủy giao dịch PayOS đang chờ"
              onPress={handleCancelPayos}
              loading={cancellingPayment}
              loadingTitle="Đang hủy thanh toán..."
              variant="secondary"
              icon={XCircle}
              iconPosition="left"
            />
          ) : null}

          {canCancel ? (
            <LoadingButton
              title="Hủy lịch hẹn"
              onPress={handleCancel}
              loading={cancelling}
              loadingTitle="Đang hủy lịch..."
              variant="danger"
              icon={X}
            />
          ) : null}
          {canRebook ? (
            <LoadingButton
              title="Đặt lại dịch vụ này"
              onPress={handleRebook}
              variant="primary"
              icon={RotateCcw}
              className="shadow-lg shadow-primary/30"
            />
          ) : null}
          {feedbackStatus?.eligible_context ? (
            <View className="rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3.5 gap-2.5">
              <View className="flex-row items-center justify-between">
                <View className="flex-row items-center gap-2">
                  <Coins size={17} color="#b45309" strokeWidth={2.2} />
                  <Text className="text-amber-900 font-semibold text-sm">
                    Phản hồi sau dịch vụ
                  </Text>
                </View>
                <Text className="text-amber-800 font-bold text-sm">
                  Đã nhận {feedbackStatus.total_awarded_points} điểm
                </Text>
              </View>
              <Text className="text-amber-800 text-xs">
                Khảo sát:{" "}
                {feedbackStatus.survey.completed
                  ? `đã hoàn thành${
                      feedbackStatus.survey.awarded_points
                        ? `, +${feedbackStatus.survey.awarded_points} điểm`
                        : ""
                    }`
                  : feedbackStatus.survey.response_window_open === false
                    ? "đã hết hạn hoặc chưa có khảo sát đang mở"
                    : `chưa hoàn thành, +${feedbackStatus.survey.reward_points} điểm`}
              </Text>
              <Text className="text-amber-800 text-xs">
                Đánh giá:{" "}
                {feedbackStatus.review.completed
                  ? `đã hoàn thành${
                      feedbackStatus.review.awarded_points
                        ? `, +${feedbackStatus.review.awarded_points} điểm`
                        : ""
                    }`
                  : feedbackStatus.review.response_window_open === false
                    ? "đã hết hạn"
                    : `chưa hoàn thành, +${feedbackStatus.review.reward_points} điểm`}
              </Text>
            </View>
          ) : null}
          {canReview ? (
            <TouchableOpacity
              onPress={handleOpenReview}
              activeOpacity={0.85}
              className="rounded-2xl bg-primary py-3.5 flex-row items-center justify-center gap-2"
            >
              <Star
                size={16}
                color="#ffffff"
                fill="#ffffff"
                strokeWidth={2.2}
              />
              <Text className="text-white font-semibold text-sm">
                Đánh giá garage và dịch vụ
                {feedbackStatus?.review.reward_points
                  ? ` · +${feedbackStatus.review.reward_points} điểm`
                  : ""}
              </Text>
              <ExternalLink size={14} color="#ffffff" strokeWidth={2.4} />
            </TouchableOpacity>
          ) : null}
          {canSurvey ? (
            <TouchableOpacity
              onPress={handleOpenSurvey}
              activeOpacity={0.85}
              className="rounded-2xl bg-card border border-border py-3.5 flex-row items-center justify-center gap-2"
            >
              <ClipboardList size={16} color="#1a5fd4" strokeWidth={2.2} />
              <Text className="text-primary font-semibold text-sm">
                Khảo sát trải nghiệm
                {feedbackStatus?.survey.reward_points
                  ? ` · +${feedbackStatus.survey.reward_points} điểm`
                  : ""}
              </Text>
              <ExternalLink size={14} color="#1a5fd4" strokeWidth={2.4} />
            </TouchableOpacity>
          ) : null}
          {booking.note ? (
            <View className="flex-row items-start gap-2 rounded-xl bg-secondary px-3 py-2.5">
              <Info size={14} color="#1a5fd4" strokeWidth={2.2} />
              <View className="flex-1">
                <Text className="text-[11px] font-semibold text-primary">
                  Ghi chú của bạn
                </Text>
                <Text className="text-xs text-foreground mt-0.5 italic">
                  "{booking.note}"
                </Text>
              </View>
            </View>
          ) : null}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
