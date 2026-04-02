import { Component, useEffect, useState, type ErrorInfo, type ReactNode } from "react";
import { useAppStore, type Step } from "./store/useAppStore";
import { useImportStore } from "./store/useImportStore";
import { useProcessStore } from "./store/useProcessStore";
import { useSettingsStore } from "./store/useSettingsStore";
import { listResumableBatches } from "./api/commands";
import StepIndicator from "./components/StepIndicator";
import Step1Import from "./pages/Step1Import";
import Step2Process from "./pages/Step2Process";
import Step3Export from "./pages/Step3Export";
import Settings from "./pages/Settings";
import "./App.css";

class ErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[ErrorBoundary]", error, info.componentStack);
  }
  render() {
    if (this.state.error) {
      return (
        <div style={{ padding: 24, color: "#dc2626" }}>
          <h3>渲染出错</h3>
          <pre style={{ whiteSpace: "pre-wrap", fontSize: 13 }}>
            {this.state.error.message}
            {"\n"}
            {this.state.error.stack}
          </pre>
          <button onClick={() => this.setState({ error: null })} style={{ marginTop: 12 }}>
            重试
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function App() {
  const { currentStep, setStep, settingsOpen, openSettings, closeSettings } =
    useAppStore();
  const { novels } = useImportStore();
  const { novelId } = useProcessStore();
  const { loadFromBackend, loaded } = useSettingsStore();
  const [hasResumable, setHasResumable] = useState(false);

  // Load saved settings from backend on app start
  useEffect(() => {
    if (!loaded) {
      loadFromBackend();
    }
  }, [loaded, loadFromBackend]);

  // Check for resumable batches on startup — auto-navigate to Step 2
  useEffect(() => {
    if (novelId) return; // already in a session
    listResumableBatches()
      .then((batches) => {
        if (batches.length > 0) {
          setHasResumable(true);
          setStep(2);
        }
      })
      .catch(() => {});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleStepClick = (step: Step) => {
    // Step 2 requires at least one novel imported, an active task, or resumable batches
    if (step === 2 && novels.length === 0 && !novelId && !hasResumable) return;
    // Step 3 requires an active/completed task
    if (step === 3 && !novelId) return;
    setStep(step);
  };

  // Determine which steps are disabled
  const disabledSteps = new Set<Step>();
  if (novels.length === 0 && !novelId && !hasResumable) disabledSteps.add(2);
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
      <main className="app-main"><ErrorBoundary>{renderStep()}</ErrorBoundary></main>
      {settingsOpen && <Settings onClose={closeSettings} />}
    </div>
  );
}

export default App;
