import svgPathsDetail from '../../imports/svg-0ikchrah8d';
import { useState } from 'react';
import { ReportIssueDialog } from '../../ui/ReportIssueDialog';
import { IconButton } from '../../ui/IconButton';
import { FutureControl } from '../../ui/FutureControl';
import { cn } from '../../ui/cn';

interface FeedbackButtonsProps {
    isLiked?: boolean;
    isDisliked?: boolean;
    onLike?: () => void;
    onDislike?: () => void;
    onReport?: (issueType: string, description: string) => void;
}

export function FeedbackButtons({
    isLiked,
    isDisliked,
    onLike,
    onDislike,
    onReport,
}: FeedbackButtonsProps) {
    const [showReportDialog, setShowReportDialog] = useState(false);

    const handleReportClick = (e: React.MouseEvent) => {
        e.stopPropagation();
        setShowReportDialog(true);
    };

    const handleReportSubmit = (issueType: string, description: string) => {
        setShowReportDialog(false);
        onReport?.(issueType, description);
    };

    return (
        <div className="flex gap-[10px] items-center">
            {/* Like */}
            <IconButton
                onClick={onLike}
                size="md"
                aria-label="Like"
                className={cn(isLiked && 'opacity-100')}
            >
                <div className="size-6">
                    <svg
                        className="block size-full"
                        fill="none"
                        preserveAspectRatio="none"
                        viewBox="0 0 24 24"
                    >
                        <g clipPath="url(#clip0_thumb_up)">
                            <path
                                d={svgPathsDetail.p11b5d400}
                                stroke="hsl(var(--widget-icon-primary))"
                                strokeWidth="2"
                                fill={
                                    isLiked
                                        ? 'hsl(var(--widget-icon-active))'
                                        : 'none'
                                }
                            />
                        </g>
                        <defs>
                            <clipPath id="clip0_thumb_up">
                                <rect fill="white" height="24" width="24" />
                            </clipPath>
                        </defs>
                    </svg>
                </div>
            </IconButton>

            {/* Dislike */}
            <IconButton
                onClick={onDislike}
                size="md"
                aria-label="Dislike"
                className={cn(isDisliked && 'opacity-100')}
            >
                <div className="size-6">
                    <svg
                        className="block size-full"
                        fill="none"
                        preserveAspectRatio="none"
                        viewBox="0 0 24 24"
                    >
                        <g clipPath="url(#clip0_thumb_down)">
                            <path
                                d={svgPathsDetail.pe9ecb00}
                                stroke="hsl(var(--widget-icon-primary))"
                                strokeWidth="2"
                                fill={
                                    isDisliked
                                        ? 'hsl(var(--widget-icon-active))'
                                        : 'none'
                                }
                            />
                        </g>
                        <defs>
                            <clipPath id="clip0_thumb_down">
                                <rect fill="white" height="24" width="24" />
                            </clipPath>
                        </defs>
                    </svg>
                </div>
            </IconButton>

            {/* Report */}
            <div className="relative overflow-visible">
                {/** @future reportIssue - no backend receives a report yet, so the control is shown as "Coming soon" instead of opening a form that discards the input */}
                <FutureControl
                    id="reportIssue"
                    label="Report"
                    size="md"
                    hintAlign="end"
                    onClick={handleReportClick}
                >
                    <div className="size-6">
                        <svg
                            className="block size-full"
                            fill="none"
                            preserveAspectRatio="none"
                            viewBox="0 0 24 24"
                        >
                            <g clipPath="url(#clip0_report)">
                                <path
                                    d={svgPathsDetail.p3889b800}
                                    fill="hsl(var(--widget-icon-primary))"
                                />
                            </g>
                            <defs>
                                <clipPath id="clip0_report">
                                    <rect fill="white" height="24" width="24" />
                                </clipPath>
                            </defs>
                        </svg>
                    </div>
                </FutureControl>

                {/* The dialog is kept and wired back in when the backend exists. FutureControl never calls the handler above. */}
                {showReportDialog && (
                    <ReportIssueDialog
                        onSubmit={handleReportSubmit}
                        onCancel={() => setShowReportDialog(false)}
                    />
                )}
            </div>
        </div>
    );
}
