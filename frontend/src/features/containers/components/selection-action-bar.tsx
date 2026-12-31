import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
	CheckIcon,
	CopyIcon,
	PinIcon,
	PinOffIcon,
	XIcon,
} from "@/components/ui/icons";
import { cn } from "@/lib/utils";

interface SelectionActionBarProps {
	selectedCount: number;
	onCopy: () => void;
	onTogglePin: () => void;
	pinActionLabel: "pin" | "unpin";
	onClear: () => void;
}

export function SelectionActionBar({
	selectedCount,
	onCopy,
	onTogglePin,
	pinActionLabel,
	onClear,
}: SelectionActionBarProps) {
	const [copied, setCopied] = useState(false);
	const [isVisible, setIsVisible] = useState(false);

	// Hide again once the selection clears, so the next one animates in.
	if (selectedCount === 0 && isVisible) {
		setIsVisible(false);
	}

	useEffect(() => {
		if (selectedCount === 0) return;
		// Small delay for enter animation
		const timer = setTimeout(() => setIsVisible(true), 10);
		return () => clearTimeout(timer);
	}, [selectedCount]);

	const handleCopy = () => {
		onCopy();
		setCopied(true);
		setTimeout(() => setCopied(false), 1500);
	};

	if (selectedCount === 0) return null;

	return (
		<div
			className={cn(
				"sticky top-0 z-20 flex items-center justify-between gap-4 px-4 py-2",
				"bg-primary/[0.06] border-b border-primary/20 backdrop-blur-sm",
				"transition-all duration-300 ease-out",
				isVisible ? "opacity-100 translate-y-0" : "opacity-0 -translate-y-2",
			)}
		>
			<div className="flex items-center gap-3">
				<div className="relative flex items-center justify-center">
					<span className="absolute size-2 rounded-full bg-primary/60 animate-ping" />
					<span className="relative size-2 rounded-full bg-primary" />
				</div>
				<span className="text-sm font-medium text-foreground/90 tabular-nums">
					<span className="text-primary font-semibold">{selectedCount}</span>{" "}
					{selectedCount === 1 ? "line" : "lines"} selected
				</span>
			</div>

			<div className="flex items-center gap-2">
				<Button
					size="sm"
					onClick={handleCopy}
					className={cn(
						"h-7 px-3 text-xs font-medium gap-1.5",
						"transition-all duration-200",
						"shadow-sm hover:shadow",
						copied && "bg-feedback-success-background text-feedback-success-foreground hover:bg-feedback-success-background",
					)}
				>
					{copied ? (
						<>
							<CheckIcon className="size-3.5" />
							Copied!
						</>
					) : (
						<>
							<CopyIcon className="size-3.5" />
							Copy
						</>
					)}
				</Button>
				<Button
					size="sm"
					variant="outline"
					onClick={onTogglePin}
					className="h-7 px-3 text-xs font-medium gap-1.5"
				>
					{pinActionLabel === "unpin" ? (
						<>
							<PinOffIcon className="size-3.5" />
							Unpin
						</>
					) : (
						<>
							<PinIcon className="size-3.5" />
							Pin
						</>
					)}
				</Button>
				<Button
					size="sm"
					variant="ghost"
					onClick={onClear}
					className={cn(
						"h-7 w-7 p-0",
						"text-muted-foreground hover:text-foreground",
						"transition-colors duration-150",
					)}
					aria-label="Clear selection"
				>
					<XIcon className="size-3.5" />
				</Button>
			</div>
		</div>
	);
}
