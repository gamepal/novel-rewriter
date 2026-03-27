import { useEffect } from "react";
import { useAppStore, type Step } from "./store/useAppStore";
import { useImportStore } from "./store/useImportStore";
import { useProcessStore } from "./store/useProcessStore";
import { useSettingsStore } from "./store/useSettingsStore";
import StepIndicator from "./components/StepIndicator";
import Step1Import from "./pages/Step1Import";
import Step2Process from "./pages/Step2Process";
import Step3Export from "./pages/Step3Export";
import Settings from "./pages/Settings";
import "./App.css";

function App() {
  const { currentStep, setStep, settingsOpen, openSettings, closeSettings } =
    useAppStore();
  const { novels } = useImportStore();
  const { novelId } = useProcessStore();
  const { loadFromBackend, loaded } = useSettingsStore();

  // Load saved settings from backend on app start
  useEffect(() => {
    if (!loaded) {
      loadFromBackend();
    }
  }, [loaded, loadFromBackend]);

  const handleStepClick = (step: Step) => {
    // Step 2 requires at least one novel imported or an active task
    if (step === 2 && novels.length === 0 && !novelId) return;
    // Step 3 requires an active/completed task
    if (step === 3 && !novelId) return;
    setStep(step);
  };

  // Determine which steps are disabled
  const disabledSteps = new Set<Step>();
  if (novels.length === 0 && !novelId) disabledSteps.add(2);
  if (!novelId) disabledSteps.add(3);

  const renderStep = () => {
    switch (currentStep) {
      case 1:
        return <Step1Import />;
      case 2:
        return <Step2Process />;
      case 3:
        return <Step3Export />;
    }
  };

  return (
    <div className="app">
      <header className="app-header">
        <div className="app-title">墨工坊</div>
        <StepIndicator
          currentStep={currentStep}
          onStepClick={handleStepClick}
          disabledSteps={disabledSteps}
        />
        <button
          className="settings-btn"
          onClick={openSettings}
          data-testid="settings-btn"
        >
          系统设置
        </button>
      </header>
      <main className="app-main">{renderStep()}</main>
      {settingsOpen && <Settings onClose={closeSettings} />}
    </div>
  );
}

export default App;
