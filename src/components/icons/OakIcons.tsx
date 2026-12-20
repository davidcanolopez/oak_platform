import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  Calendar,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Compass,
  Download,
  Eye,
  EyeOff,
  Flag,
  Heart,
  Home,
  ImagePlus,
  Info,
  LayoutDashboard,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Menu,
  Mountain,
  RotateCw,
  Search,
  SlidersHorizontal,
  TrendingUp,
  User,
  Users,
  WifiOff,
  X,
} from "lucide-react";
import { prefersReducedMotion } from "@/lib/brand/tokens";

export type OakIconName =
  | "nav-home"
  | "nav-explore"
  | "nav-search"
  | "nav-challenges"
  | "nav-trajectory"
  | "account-profile"
  | "pro-workspace"
  | "pro-events"
  | "pro-participants"
  | "pro-comms"
  | "pro-analytics"
  | "fav-outline"
  | "fav-saved"
  | "action-filter"
  | "action-close"
  | "action-chevron-right"
  | "action-chevron-left"
  | "action-download"
  | "action-retry"
  | "action-menu"
  | "action-logout"
  | "action-eye"
  | "action-eye-off"
  | "meta-calendar"
  | "meta-location"
  | "meta-route"
  | "status-success"
  | "status-warning"
  | "status-danger"
  | "status-disabled"
  | "status-info"
  | "state-loading"
  | "state-offline"
  | "upload-media";

export interface OakIconProps {
  name: OakIconName;
  size?: 16 | 20 | 24;
  className?: string;
  animate?: boolean;
}

export const OAK_ICON_NAMES: readonly OakIconName[] = [
  "nav-home",
  "nav-explore",
  "nav-search",
  "nav-challenges",
  "nav-trajectory",
  "account-profile",
  "pro-workspace",
  "pro-events",
  "pro-participants",
  "pro-comms",
  "pro-analytics",
  "fav-outline",
  "fav-saved",
  "action-filter",
  "action-close",
  "action-chevron-right",
  "action-chevron-left",
  "action-download",
  "action-retry",
  "action-menu",
  "action-logout",
  "action-eye",
  "action-eye-off",
  "meta-calendar",
  "meta-location",
  "meta-route",
  "status-success",
  "status-warning",
  "status-danger",
  "status-disabled",
  "status-info",
  "state-loading",
  "state-offline",
  "upload-media",
];

/**
 * Renders a consistent WCAG-safe inline SVG icon (lucide-react, strokeWidth 2, aria-hidden).
 */
export function OakIcon({ name, size = 20, className, animate = true }: OakIconProps) {
  const sharedProps = {
    size,
    strokeWidth: 2,
    "aria-hidden": true as const,
    focusable: false as const,
    className: className ? `shrink-0 ${className}` : "shrink-0",
  };

  switch (name) {
    case "nav-home":
      return <Home {...sharedProps} />;
    case "nav-explore":
      return <Compass {...sharedProps} />;
    case "nav-search":
      return <Search {...sharedProps} />;
    case "nav-challenges":
      return <Flag {...sharedProps} />;
    case "nav-trajectory":
      return <TrendingUp {...sharedProps} />;
    case "account-profile":
      return <User {...sharedProps} />;
    case "pro-workspace":
      return <LayoutDashboard {...sharedProps} />;
    case "pro-events":
      return <CalendarDays {...sharedProps} />;
    case "pro-participants":
      return <Users {...sharedProps} />;
    case "pro-comms":
      return <Mail {...sharedProps} />;
    case "pro-analytics":
      return <BarChart3 {...sharedProps} />;
    case "fav-outline":
      return <Heart {...sharedProps} fill="none" />;
    case "fav-saved":
      return <Heart {...sharedProps} fill="currentColor" />;
    case "action-filter":
      return <SlidersHorizontal {...sharedProps} />;
    case "action-close":
      return <X {...sharedProps} />;
    case "action-chevron-right":
      return <ChevronRight {...sharedProps} />;
    case "action-chevron-left":
      return <ChevronLeft {...sharedProps} />;
    case "action-download":
      return <Download {...sharedProps} />;
    case "action-retry":
      return <RotateCw {...sharedProps} />;
    case "action-menu":
      return <Menu {...sharedProps} />;
    case "action-logout":
      return <LogOut {...sharedProps} />;
    case "action-eye":
      return <Eye {...sharedProps} />;
    case "action-eye-off":
      return <EyeOff {...sharedProps} />;
    case "meta-calendar":
      return <Calendar {...sharedProps} />;
    case "meta-location":
      return <MapPin {...sharedProps} />;
    case "meta-route":
      return <Mountain {...sharedProps} />;
    case "status-success":
      return <CheckCircle2 {...sharedProps} />;
    case "status-warning":
      return <AlertTriangle {...sharedProps} />;
    case "status-danger":
      return <AlertCircle {...sharedProps} />;
    case "status-disabled":
      return <Lock {...sharedProps} />;
    case "status-info":
      return <Info {...sharedProps} />;
    case "state-loading": {
      const shouldSpin = animate && !prefersReducedMotion();
      const spinClass = shouldSpin ? "oak-spinner" : "";
      const merged = [sharedProps.className, spinClass].filter(Boolean).join(" ");
      return <Loader2 {...sharedProps} className={merged} />;
    }
    case "state-offline":
      return <WifiOff {...sharedProps} />;
    case "upload-media":
      return <ImagePlus {...sharedProps} />;
  }
}
