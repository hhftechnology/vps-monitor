import "@xterm/xterm/css/xterm.css";

import { FitAddon } from "@xterm/addon-fit";
import type { ITheme } from "@xterm/xterm";
import { Terminal as XTerm } from "@xterm/xterm";
import { useTheme } from "next-themes";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "@/lib/notifications";
import { Button } from "@/components/ui/button";
import { ArrowDownIcon, CopyIcon, RefreshCwIcon } from "@/components/ui/icons";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import { getAuthToken } from "@/lib/api-client";
import { API_BASE_URL } from "@/types/api";

interface TerminalProps {
	containerId: string;
	host: string;
}

function getTerminalTheme(): ITheme {
	// Resolve the actual YADS colors before passing them to the canvas renderer.
	const styles = getComputedStyle(document.documentElement);
	const color = (token: string) => styles.getPropertyValue("--" + token).trim();
	return {
		background: color("surface-canvas"),
		foreground: color("content-primary"),
		cursor: color("content-emphasized"),
		cursorAccent: color("surface-canvas"),
		selectionBackground: color("surface-background-emphasized"),
		selectionInactiveBackground: color("surface-background-subtle"),
		black: color("content-primary"),
		red: color("decorative-red-highlight"),
		green: color("decorative-green-highlight"),
		yellow: color("decorative-yellow-highlight"),
		blue: color("decorative-blue-highlight"),
		magenta: color("decorative-purple-highlight"),
		cyan: color("decorative-cyan-highlight"),
		white: color("content-subtle"),
		brightBlack: color("content-subtle"),
		brightRed: color("decorative-red-foreground"),
		brightGreen: color("decorative-green-foreground"),
		brightYellow: color("decorative-yellow-foreground"),
		brightBlue: color("decorative-blue-foreground"),
		brightMagenta: color("decorative-purple-foreground"),
		brightCyan: color("decorative-cyan-foreground"),
		brightWhite: color("content-emphasized"),
	};
}

const createTerminal = (theme: ITheme) => {
	const term = new XTerm({
		cursorBlink: !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
		cursorStyle: "bar",
		cursorWidth: 5,
		scrollback: 10000,
		fastScrollModifier: "shift",
		fastScrollSensitivity: 5,
		theme,
		fontFamily:
			'"Geist Mono", "Geist Mono Variable", ui-monospace, SFMono-Regular, Menlo, Monaco, "Courier New", monospace',
		fontSize: 14,
		minimumContrastRatio: 4.5,
		lineHeight: 1.5,
		letterSpacing: 0.5,
		allowProposedApi: true,
	});

	const fitAddon = new FitAddon();
	term.loadAddon(fitAddon);

	return { term, fitAddon };
};

const buildWebSocketUrl = (containerId: string, host: string) => {
	let wsHost: string;
	let wsProtocol: string;

	if (API_BASE_URL) {
		const apiUrl = new URL(API_BASE_URL, window.location.href);
		wsHost = apiUrl.host;
		wsProtocol = apiUrl.protocol === "https:" ? "wss:" : "ws:";
	} else {
		wsHost = window.location.host;
		wsProtocol = window.location.protocol === "https:" ? "wss:" : "ws:";
	}

	const token = getAuthToken();
	const params = new URLSearchParams({ host });
	if (token) {
		params.set("token", token);
	}

	return `${wsProtocol}//${wsHost}/api/v1/containers/${containerId}/exec?${params.toString()}`;
};

export function Terminal({ containerId, host }: TerminalProps) {
	const { resolvedTheme } = useTheme();
	const terminalRef = useRef<HTMLDivElement>(null);
	const xtermRef = useRef<XTerm | null>(null);
	const fitAddonRef = useRef<FitAddon | null>(null);
	const wsRef = useRef<WebSocket | null>(null);
	const cleanupRef = useRef<(() => void) | null>(null);
	const [isConnected, setIsConnected] = useState(false);
	const [isReconnecting, setIsReconnecting] = useState(false);

	// Restyle the current terminal without reconnecting the session.
	useEffect(() => {
		if (xtermRef.current) {
			xtermRef.current.options.theme = getTerminalTheme();
		}
	}, [resolvedTheme]);

	const handleCopyTerminal = () => {
		if (!xtermRef.current) return;

		const selection = xtermRef.current.getSelection();
		if (selection) {
			navigator.clipboard.writeText(selection);
			toast.success("Selection copied to clipboard");
			return;
		}

		xtermRef.current.selectAll();
		const allContent = xtermRef.current.getSelection();
		xtermRef.current.clearSelection();
		if (allContent) {
			navigator.clipboard.writeText(allContent);
			toast.success("Terminal content copied to clipboard");
		}
	};

	const handleScrollToBottom = () => {
		if (!xtermRef.current) return;
		const buffer = xtermRef.current.buffer.active;
		xtermRef.current.scrollToLine(buffer.baseY + buffer.cursorY);
	};

	const connect = useCallback(() => {
		if (!terminalRef.current) return;

		if (cleanupRef.current) {
			cleanupRef.current();
			cleanupRef.current = null;
		}

		setIsReconnecting(true);

		let term = xtermRef.current;
		let fitAddon = fitAddonRef.current;

		if (!term || !fitAddon) {
			const created = createTerminal(getTerminalTheme());
			term = created.term;
			fitAddon = created.fitAddon;

			term.open(terminalRef.current);
			fitAddon.fit();

			xtermRef.current = term;
			fitAddonRef.current = fitAddon;
		} else {
			term.clear();
		}

		const focusTimeout = window.setTimeout(() => {
			term.focus();
		}, 100);

		const ws = new WebSocket(buildWebSocketUrl(containerId, host));
		ws.binaryType = "arraybuffer";
		wsRef.current = ws;

		const sendResize = () => {
			if (!terminalRef.current) return;
			if (ws.readyState !== WebSocket.OPEN) return;

			fitAddon.fit();
			const { cols, rows } = term;
			ws.send(JSON.stringify({ type: "resize", cols, rows }));
		};

		ws.onopen = () => {
			setIsConnected(true);
			setIsReconnecting(false);
			term.write(
				"\r\n\x1b[32m✓ Connected to container terminal\x1b[0m\r\n\r\n",
			);
			sendResize();
			term.scrollToBottom();
		};

		// With binaryType "arraybuffer" a frame is either text or an ArrayBuffer.
		ws.onmessage = (event: MessageEvent<ArrayBuffer | string>) => {
			if (event.data instanceof ArrayBuffer) {
				term.write(new Uint8Array(event.data));
			} else {
				term.write(event.data);
			}
			term.scrollToBottom();
		};

		ws.onclose = () => {
			setIsConnected(false);
			setIsReconnecting(false);
			term.write("\r\n\x1b[31m✗ Connection closed\x1b[0m\r\n");
		};

		ws.onerror = (error) => {
			console.error("WebSocket error:", error);
			setIsConnected(false);
			setIsReconnecting(false);
			term.write("\r\n\x1b[31m✗ WebSocket error\x1b[0m\r\n");
		};

		const dataSubscription = term.onData((data) => {
			if (ws.readyState === WebSocket.OPEN) {
				ws.send(data);
				term.scrollToBottom();
			}
		});

		window.addEventListener("resize", sendResize);
		const resizeObserver =
			"ResizeObserver" in window
				? new ResizeObserver(() => {
						sendResize();
					})
				: null;

		if (resizeObserver && terminalRef.current) {
			resizeObserver.observe(terminalRef.current);
		}

		const resizeTimeout = window.setTimeout(() => {
			sendResize();
		}, 100);

		cleanupRef.current = () => {
			window.removeEventListener("resize", sendResize);
			resizeObserver?.disconnect();
			window.clearTimeout(resizeTimeout);
			window.clearTimeout(focusTimeout);
			dataSubscription.dispose();
			if (
				ws.readyState === WebSocket.OPEN ||
				ws.readyState === WebSocket.CONNECTING
			) {
				ws.close();
			}
		};
	}, [containerId, host]);

	const handleReconnect = () => {
		if (isReconnecting) return;
		toast.info("Reconnecting to terminal...");
		connect();
	};

	useEffect(() => {
		connect();

		return () => {
			if (cleanupRef.current) {
				cleanupRef.current();
				cleanupRef.current = null;
			}
			if (xtermRef.current) {
				xtermRef.current.dispose();
				xtermRef.current = null;
				fitAddonRef.current = null;
			}
		};
	}, [connect]);

	return (
		<div className="flex h-full min-h-0 w-full flex-col">
			<div className="flex shrink-0 items-center justify-between border-b border-border/70 bg-muted/30 px-3 py-2">
				<div className="flex items-center gap-2">
					<div className="flex items-center gap-1.5">
						<div
							className={`size-2 rounded-full ${isConnected ? "bg-feedback-success-highlight" : "bg-feedback-danger-highlight"}`}
						/>
						<span className="text-xs font-medium text-muted-foreground">
							{isConnected ? "Connected" : "Disconnected"}
						</span>
					</div>
				</div>
				<div className="flex items-center gap-1">
					<Tooltip>
						<TooltipTrigger asChild>
							<Button
								variant="ghost"
								size="sm"
								onClick={handleReconnect}
								aria-label="Reconnect"
								disabled={isReconnecting || isConnected}
								className="h-7 px-2"
							>
								<RefreshCwIcon
									className={`size-3.5 ${isReconnecting ? "animate-spin" : ""}`}
								/>
							</Button>
						</TooltipTrigger>
						<TooltipContent>
							{isConnected
								? "Connected"
								: isReconnecting
									? "Reconnecting..."
									: "Reconnect"}
						</TooltipContent>
					</Tooltip>
					<Tooltip>
						<TooltipTrigger asChild>
							<Button
								variant="ghost"
								size="sm"
								onClick={handleScrollToBottom}
								aria-label="Scroll to bottom"
								className="h-7 px-2"
							>
								<ArrowDownIcon className="size-3.5" />
							</Button>
						</TooltipTrigger>
						<TooltipContent>Scroll to bottom</TooltipContent>
					</Tooltip>
					<Tooltip>
						<TooltipTrigger asChild>
							<Button
								variant="ghost"
								size="sm"
								onClick={handleCopyTerminal}
								aria-label="Copy terminal content"
								className="h-7 px-2"
							>
								<CopyIcon className="size-3.5" />
							</Button>
						</TooltipTrigger>
						<TooltipContent>Copy terminal content</TooltipContent>
					</Tooltip>
				</div>
			</div>

			<div
				ref={terminalRef}
				className="min-h-64 w-full flex-1 overflow-hidden bg-background p-2 pb-4"
			/>
		</div>
	);
}
