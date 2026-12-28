import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import App from "./App.jsx"
import "./index.css"
import { AuthProvider } from "./contexts/AuthContext.jsx"
import { ApiProvider } from "./contexts/ApiContext.jsx"
import { ServiceAvailabilityProvider } from "./contexts/ServiceAvailabilityContext.jsx"

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <ApiProvider>
      <AuthProvider>
        <ServiceAvailabilityProvider>
          <App />
        </ServiceAvailabilityProvider>
      </AuthProvider>
    </ApiProvider>
  </StrictMode>,
)
