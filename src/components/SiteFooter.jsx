import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/Authcontext";
import "../styles/SiteFooter.css";

function FooterLinkGroup({
  id,
  title,
  isMobile,
  expandedGroup,
  onToggle,
  children,
}) {
  const isExpanded = !isMobile || expandedGroup === id;
  const panelId = `footer-${id}-links`;

  return (
    <section
      className={`footer-link-group${isMobile && isExpanded ? " is-expanded" : ""}`}
      aria-label={`${title} links`}
    >
      <h2 className="footer-link-group-heading">{title}</h2>
      <button
        type="button"
        className="footer-group-toggle"
        aria-expanded={isExpanded}
        aria-controls={panelId}
        onClick={() => onToggle(id)}
      >
        <span>{title}</span>
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      <div
        id={panelId}
        className="footer-link-panel"
        aria-hidden={!isExpanded}
        inert={isMobile && !isExpanded}
      >
        <div className="footer-link-panel-inner">{children}</div>
      </div>
    </section>
  );
}

function SiteFooter() {
  const { user } = useAuth();
  const homePath = user ? "/customer" : "/";
  const [isMobile, setIsMobile] = useState(
    () => window.matchMedia("(max-width: 767px)").matches
  );
  const [expandedGroup, setExpandedGroup] = useState(null);

  useEffect(() => {
    const mobileQuery = window.matchMedia("(max-width: 767px)");
    const updateMobileState = () => setIsMobile(mobileQuery.matches);

    updateMobileState();
    mobileQuery.addEventListener("change", updateMobileState);

    return () =>
      mobileQuery.removeEventListener("change", updateMobileState);
  }, []);

  const toggleGroup = (groupId) => {
    setExpandedGroup((currentGroup) =>
      currentGroup === groupId ? null : groupId
    );
  };

  return (
    <footer className="home-footer">
      <div className="footer-inner">
        <div className="footer-branding">
          <Link
            to={homePath}
            className="footer-brand"
            aria-label="Cactus Café home"
          >
            <span className="footer-monogram" aria-hidden="true">
              C
            </span>
            <span>Cactus Café</span>
          </Link>
          <p className="footer-note">Freshly made, thoughtfully shared.</p>
        </div>

        <nav className="footer-navigation" aria-label="Footer navigation">
          <FooterLinkGroup
            id="shop"
            title="Shop"
            isMobile={isMobile}
            expandedGroup={expandedGroup}
            onToggle={toggleGroup}
          >
            <ul>
              <li>
                <Link to="/menu">All Products</Link>
              </li>
              <li>
                <span className="footer-link-unavailable" aria-disabled="true">
                  Best Sellers
                </span>
              </li>
              <li>
                <span className="footer-link-unavailable" aria-disabled="true">
                  Deals
                </span>
              </li>
              <li>
                <span className="footer-link-unavailable" aria-disabled="true">
                  New Products
                </span>
              </li>
            </ul>
          </FooterLinkGroup>

          <FooterLinkGroup
            id="help"
            title="Help"
            isMobile={isMobile}
            expandedGroup={expandedGroup}
            onToggle={toggleGroup}
          >
            <ul>
              <li>
                <Link to="/my-orders">Track Order</Link>
              </li>
              <li>
                <span className="footer-link-unavailable" aria-disabled="true">
                  Returns &amp; Refunds
                </span>
              </li>
              <li>
                <span className="footer-link-unavailable" aria-disabled="true">
                  Shipping Info
                </span>
              </li>
              <li>
                <span className="footer-link-unavailable" aria-disabled="true">
                  FAQs
                </span>
              </li>
            </ul>
          </FooterLinkGroup>

          <FooterLinkGroup
            id="about"
            title="About"
            isMobile={isMobile}
            expandedGroup={expandedGroup}
            onToggle={toggleGroup}
          >
            <ul>
              <li>
                <Link to="/about">Our Story</Link>
              </li>
              <li>
                <span className="footer-link-unavailable" aria-disabled="true">
                  Careers
                </span>
              </li>
            </ul>
          </FooterLinkGroup>
        </nav>

        <div className="footer-bottom">
          <nav className="footer-legal" aria-label="Legal information">
            <Link to="/terms">Terms &amp; Conditions</Link>
            <Link to="/privacy">Privacy Policy</Link>
          </nav>
          <p className="footer-copyright">
            © {new Date().getFullYear()} Cactus Café. All rights reserved.
          </p>
        </div>
      </div>
    </footer>
  );
}

export default SiteFooter;
