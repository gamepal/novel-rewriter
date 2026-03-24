import { useAppStore } from "./store/useAppStore";
import StepIndicator from "./components/StepIndicator";
import Step1Import from "./pages/Step1Import";
import Step2Process from "./pages/Step2Process";
import Step3Export from "./pages/Step3Export";
import Settings from "./pages/Settings";
import "./App.css";

function App() {
  const { currentStep, setStep, settingsOpen, openSettings, closeSettings } =
    useAppStore();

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
        <StepIndicator currentStep={currentStep} onStepClick={setStep} />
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
