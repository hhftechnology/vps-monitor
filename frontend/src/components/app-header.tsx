import { navLayer } from "@/design-system/lib/layers";
import { revealNavItem } from "@/lib/reveal-nav-item";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { BrandMark } from "./BrandMark";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { LogOutIcon, SettingsIcon } from "@/components/ui/icons";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import { useAuth } from "@/contexts/auth-context";

const NAV_ITEMS = [
	{ to: "/", label: "Containers", exact: true },
	{ to: "/images", label: "Images", exact: false },
	{ to: "/volumes", label: "Volumes", exact: false },
	{ to: "/networks", label: "Networks", exact: false },
	{ to: "/search", label: "Search", exact: false },
    { to: "/stats", label: "Stats", exact: false },
    { to: "/alerts", label: "Alerts", exact: false },
    { to: "/scan-history", label: "Scans", exact: false },
    { to: "/sbom-history", label: "SBOMs", exact: false },
] as const;

// text-sm on mobile keeps the labels on one phone-width row; the vertical
// padding carries the touch target instead.
const navLinkClass =
	"rounded-md px-2.5 py-2 text-sm whitespace-nowrap text-muted-foreground hover:text-foreground sm:py-1.5";

export function AppHeader() {
	const { logout, user, isAuthEnabled } = useAuth();
	const navigate = useNavigate();
	const pathname = useLocation({ select: (location) => location.pathname });

	// Leave the page first, so its queries don't refetch without a token.
	const handleLogout = async () => {
		await navigate({ to: "/login" });
		logout();
	};

	return (
		<header className={`${navLayer} sticky top-0 border-b border-border/70 bg-background/85 backdrop-blur-sm`}>
			<div className="app-width flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-3 xl:h-14 xl:flex-nowrap xl:py-0 sm:pr-2 lg:px-8 lg:pr-4">
				<Link
					to="/"
					className="flex items-center gap-2 shrink-0 text-base font-semibold tracking-tight text-content-emphasized" title={import.meta.env.VITE_APP_VERSION}
				>
					<BrandMark className="w-10" /> VPS Monitor
				</Link>

				<div className="ml-auto flex shrink-0 items-center gap-0.5 xl:order-last">
					{/* Settings are admin-only on the server; read-only users would only see errors. */}
					{user?.role !== "read" && (
						<Tooltip>
							<TooltipTrigger asChild>
								<Button variant="ghost" size="icon-sm" asChild>
									<Link to="/settings" aria-label="Settings">
										<SettingsIcon className="size-4" />
									</Link>
								</Button>
							</TooltipTrigger>
							<TooltipContent>Settings</TooltipContent>
						</Tooltip>
					)}

					<ThemeToggle />

					{isAuthEnabled && (
						<Tooltip>
							<TooltipTrigger asChild>
								<Button
									variant="ghost"
									size="icon-sm"
									onClick={handleLogout}
									aria-label="Log out"
								>
									<LogOutIcon className="size-4" />
								</Button>
							</TooltipTrigger>
							<TooltipContent>
								Log out{user?.username ? ` (${user.username})` : ""}
							</TooltipContent>
						</Tooltip>
					)}
				</div>

				<nav aria-label="Main navigation" className="order-last -mx-2.5 flex w-full min-w-0 items-center gap-0.5 overflow-x-auto px-2.5 xl:order-none xl:mx-0 xl:w-auto xl:px-0">
					{NAV_ITEMS.map((item) => (
						<Link
							key={item.to}
							ref={item.to === pathname ? revealNavItem : undefined}
							to={item.to}
							activeOptions={{ exact: item.exact }}
							activeProps={{ className: "bg-muted text-foreground" }}
							className={navLinkClass}
						>
							{item.label}
						</Link>
					))}
				</nav>
			</div>
		</header>
	);
}
