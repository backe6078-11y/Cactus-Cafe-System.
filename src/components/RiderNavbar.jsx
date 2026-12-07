import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { useAuth } from "../context/Authcontext";
import { logout } from "../services/authService";
import "../styles/RiderNavbar.css";

function RiderNavbar() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState("");

  const handleLogout = async () => {
    if (isLoggingOut) return;

    setLogoutError("");
    setIsLoggingOut(true);

    try {
      await logout();
      navigate("/", { replace: true });
    } catch (error) {
      console.error("Rider logout error:", error);
      setLogoutError("Unable to log out. Please try again.");
    } finally {
      setIsLoggingOut(false);
    }
  };

  return (
    <header className="rider-navbar">
      <div className="rider-navbar-content">
        <div className="rider-navbar-brand" aria-label="Cactus Cafe Rider">
          <span className="rider-navbar-monogram" aria-hidden="true">C</span>
          <span className="rider-navbar-brand-copy">
            <strong>Cactus Café</strong>
            <span>Rider</span>
          </span>
        </div>
        <span className="rider-navbar-name">{user?.name?.trim() || "Rider"}</span>
        <button
          type="button"
          className="rider-navbar-logout"
          onClick={handleLogout}
          disabled={isLoggingOut}
        >
          {isLoggingOut ? "Logging out..." : "Logout"}
        </button>
      </div>
      {logoutError && (
        <p className="rider-navbar-error" role="alert">{logoutError}</p>
      )}
    </header>
  );
}

export default RiderNavbar;
