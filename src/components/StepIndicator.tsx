import type { Step } from "../store/useAppStore";

interface StepIndicatorProps {
  currentStep: Step;
  onStepClick: (step: Step) => void;
}

const STEP_LABELS: Record<Step, string> = {
  1: "导入 & 配置",
  2: "改写处理",
  3: "导出",
};

export default function StepIndicator({
  currentStep,
  onStepClick,
}: StepIndicatorProps) {
  return (
    <nav className="step-indicator" data-testid="step-indicator">
      {([1, 2, 3] as Step[]).map((step) => (
        <button
          key={step}
          className={`step-item ${step === currentStep ? "active" : ""} ${step < currentStep ? "completed" : ""}`}
          onClick={() => onStepClick(step)}
          data-testid={`step-${step}`}
        >
          <span className="step-number">{step}</span>
          <span className="step-label">{STEP_LABELS[step]}</span>
        </button>
      ))}
    </nav>
  );
}
