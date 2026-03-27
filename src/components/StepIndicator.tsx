import type { Step } from "../store/useAppStore";

interface StepIndicatorProps {
  currentStep: Step;
  onStepClick: (step: Step) => void;
  disabledSteps?: Set<Step>;
}

const STEP_LABELS: Record<Step, string> = {
  1: "导入 & 配置",
  2: "改写处理",
  3: "导出",
};

export default function StepIndicator({
  currentStep,
  onStepClick,
  disabledSteps,
}: StepIndicatorProps) {
  return (
    <nav className="step-indicator" data-testid="step-indicator">
      {([1, 2, 3] as Step[]).map((step) => {
        const isDisabled = disabledSteps?.has(step) ?? false;
        return (
          <button
            key={step}
            className={`step-item ${step === currentStep ? "active" : ""} ${step < currentStep ? "completed" : ""} ${isDisabled ? "disabled" : ""}`}
            onClick={() => !isDisabled && onStepClick(step)}
            disabled={isDisabled}
            data-testid={`step-${step}`}
          >
            <span className="step-number">{step}</span>
            <span className="step-label">{STEP_LABELS[step]}</span>
          </button>
        );
      })}
    </nav>
  );
}
