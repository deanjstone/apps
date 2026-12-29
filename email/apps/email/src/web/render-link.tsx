import { Link } from "react-router";
import type { RenderLink } from "@/lib/nav-link";
import { isInternalHref } from "./shell-nav";

// How the shell draws a link: a path in this app stays in the router, so a tab
// tap does not reload the page; another app's address is a plain anchor.
export const renderRouterLink: RenderLink = ({ href, ...props }) =>
  isInternalHref(href) ? <Link to={href} {...props} /> : <a href={href} {...props} />;
