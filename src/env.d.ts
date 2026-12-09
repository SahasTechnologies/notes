/// <reference types="astro/client" />

import type { SiteData } from './lib/site-data';

declare global {
  namespace App {
    interface Locals {
      siteData?: SiteData;
    }
  }
}

export {};
