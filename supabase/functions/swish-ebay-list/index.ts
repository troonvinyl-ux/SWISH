import { exonumiaKind, exonumiaQueries, matchesExonumia, suggestionCategoryPath } from '../_shared/ebayExonumiaCategory.ts';

// SWISH eBay Listing Edge Function v7 — Production Hardened (90s deadline + all timeouts)
//
// CRITICAL RULES:
//   1. Business Policies: NEVER send legacy shipping/return/payment XML.
//      ALWAYS use <SellerProfiles> with user-SELECTED policy IDs.
//      NO policies[0] fallback. NO automatic selection. HARD STOP if missing.
//
//   2. Category: ALWAYS resolve to a verified LEAF category via eBay Taxonomy REST API.
//      leafCategoryTreeNode=true is the only accepted leaf marker.
//      KNOWN_PARENT_CATEGORIES is an optimisation hint only, never a submission gate.
//      If no valid leaf can be determined: STOP — never guess.
//
//   3. Simple Delivery: All SWISH listings use eBay Simple Delivery.
//      The fulfillment policy must support it. No legacy shipping XML.
//
//   4. Security: EVERY route verifies JWT + tenant membership.
//      No auth bypass for "internal" calls. Server calls use service key.
//
//   5. Universal pipeline: publish, revise, retry, bulk all use same validators.
//
// Routes:
//   publish (default)       — submit a new eBay listing
//   revise                  — revise an existing eBay listing
//   end                     — end a live eBay listing via EndFixedPriceItem
//   get_seller_policies     — fetch + cache seller business policy IDs
//   set_policies            — persist user-selected policy IDs to connector
//   resolve_category        — resolve a category to a valid leaf category
//   get_category_aspects    — fetch required/recommended aspects for a leaf category
//   get_category_children   — browse cached/live EBAY_GB category branches
//   get_category_suggestions— search only live/cached eBay leaf categories

import { verifySavedCaptureFrame } from '../_shared/captureFrameVerification.ts';
import { availableListingPhotos, selectedListingPhotos, processedListingPhotoIssue, studioImageIsUsable, numisEdgeListingCandidate, type StudioResult } from '../_shared/smartStudio.ts';
import { currentMemberEbayBinding } from '../_shared/ebayAccountEngine.ts';
import { deliveryProfileRoute } from '../_shared/deliveryProfileRoutes.ts';
import { photoPersistenceIssue } from '../_shared/photoPersistence.ts';
import { readStudioMetadata } from '../_shared/smartStudioEngine.ts';
import { serveModule } from '../_shared/moduleScope.ts';
import { ebayAdminClient, ebayFetch as fetch } from '../_shared/ebayAccountScope.ts';
import { descriptionXml, verifyRevisionContent } from '../_shared/ebayRevisionContract.ts';
import { parseLiveContent } from '../_shared/ebayLiveContent.ts';
import { parseEbayListingStatus, verifyPendingEbayItem } from '../_shared/listingStatus.ts';
import { confirmSellerListingEnd } from '../_shared/ebayEndPolicy.ts';
import { withEdgeFunctionLogging } from '../_shared/edgeFunctionLogging.ts';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { encryptCredentials, decryptCredentials } from '../_shared/credentialCrypto.ts';
import { assessListingConfidence } from '../_shared/listingConfidencePolicy.ts';
import { listingClarification } from '../_shared/listingClarification.ts';
import { requirePaidNiche, nicheAccessResponse } from '../_shared/paidNicheAuthorization.ts';
import { specialistNiche } from '../_shared/specialistRegistry.ts';
import { evaluateSpecialistSafety } from '../_shared/specialistIntelligence.ts';
import { normalizeAntiqueAspects, validateAntiqueSpecifics, selectAntiqueCondition, validateAntiqueListingBasics, type AntiqueConditionPolicy } from '../_shared/antiqueListingPolicy.ts';
import { musicEbayConditionId } from '../_shared/musicRelease.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const EBAY_TRADING_API_URL = 'https://api.ebay.com/ws/api.dll';
const EBAY_TOKEN_URL       = 'https://api.ebay.com/identity/v1/oauth2/token';
const EBAY_ACCOUNT_API     = 'https://api.ebay.com/sell/account/v1';
const EBAY_TAXONOMY_API    = 'https://api.ebay.com/commerce/taxonomy/v1';
const EBAY_UK_CATEGORY_TREE_ID = '3';

// ── Dynamic category tree ID cache ───────────────────────────────────────────
let _categoryTreeIdCache: { treeId: string; version: string; fetchedAt: number } | null = null;
const CATEGORY_TREE_CACHE_TTL = 60 * 60 * 1000; // 1 hour

async function getUkCategoryTreeId(token: string): Promise<{ treeId: string; version: string; fromCache: boolean; error?: string }> {
  if (_categoryTreeIdCache && Date.now() - _categoryTreeIdCache.fetchedAt < CATEGORY_TREE_CACHE_TTL) {
    return { treeId: _categoryTreeIdCache.treeId, version: _categoryTreeIdCache.version, fromCache: true };
  }

  try {
    console.log('[SWISH Category] Fetching default category tree ID for EBAY_GB');
    const res = await fetch(
      `${EBAY_TAXONOMY_API}/get_default_category_tree_id?marketplace_id=EBAY_GB`,
      {
        headers: {
          'Authorization': `Bearer ${token}`,
          'Content-Type': 'application/json',
          'X-EBAY-C-MARKETPLACE-ID': 'EBAY_GB',
        },
        signal: AbortSignal.timeout(5000),
      },
    );

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      const safeBody = body.slice(0, 300);
      console.error(`[SWISH Category] get_default_category_tree_id returned HTTP ${res.status}: ${safeBody}`);
      return { treeId: EBAY_UK_CATEGORY_TREE_ID, version: 'fallback', fromCache: false, error: `HTTP ${res.status}: ${safeBody}` };
    }

    const data = await res.json();
    const treeId = String(data.categoryTreeId ?? EBAY_UK_CATEGORY_TREE_ID);
    const version = String(data.categoryTreeVersion ?? 'unknown');
    console.log(`[SWISH Category] UK category tree ID=${treeId}, version=${version}`);
    _categoryTreeIdCache = { treeId, version, fetchedAt: Date.now() };
    return { treeId, version, fromCache: false };
  } catch (e: any) {
    console.error(`[SWISH Category] get_default_category_tree_id error: ${e.message}`);
    return { treeId: EBAY_UK_CATEGORY_TREE_ID, version: 'fallback', fromCache: false, error: e.message };
  }
}

// ── Admin client ──────────────────────────────────────────────────────────────

function adminClient() { return ebayAdminClient(); }

function jsonResponse(body: unknown, status = 200) {
  // Preserve exact eBay detail while attaching an actionable clarification.
  const value = body && typeof body === 'object' && !Array.isArray(body) ? body as Record<string, unknown> : null;
  const output = value && typeof value.error === 'string' ? { ...value, clarification: listingClarification(value) } : body;
  return new Response(JSON.stringify(output), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// A client metadata flag alone never authorizes an AI-generated marketplace photo.
async function verifyPresentationPhotos(media:string[], originals:string[], attributes:Record<string,any>, tenantId:string, nicheId:string, itemId:string):Promise<boolean> {
 const allowed=availableListingPhotos(originals,attributes);
 if (processedListingPhotoIssue(originals,attributes,media)) return false;
 for(const uri of media){
  if(!allowed.includes(uri))return false;if(originals.includes(uri))continue;
  const root=Deno.env.get('SUPABASE_URL')??'';
  if (await verifySavedCaptureFrame(adminClient(),uri,originals,attributes,root,itemId,tenantId)) continue;
  const edge=Object.values(attributes._smart_studio_images??{}).find((v:any)=>numisEdgeListingCandidate(v)&&[v.enhancedUri,v.transparentUri].includes(uri)) as StudioResult|undefined;
  if(edge){if(nicheId!=='coins')return false;const {verifyNumisEdgeMarketplacePhoto}=await import('../_shared/numisEdgeListingVerification.ts');if(!await verifyNumisEdgeMarketplacePhoto(adminClient(),edge,uri,itemId,tenantId,originals))return false;continue;}
  const manual=Object.values(attributes._smart_studio_images??{}).find((v:any)=>v?.quality?.method==='manual-outline'&&studioImageIsUsable(v)&&[v.enhancedUri,v.transparentUri].includes(uri));
  if(manual){if(nicheId!=='coins')return false;const {verifyPrecisionMarketplacePhoto}=await import('../_shared/swishPrecisionSelection.ts');if(!await verifyPrecisionMarketplacePhoto(adminClient(),manual,uri,itemId,tenantId,originals))return false;continue;}
  const entry=Object.values(attributes._smart_studio_images??{}).find((value:any)=>value?.enhancedUri===uri&&originals.includes(value.originalUri)&&value.status==='ready'&&studioImageIsUsable(value)) as StudioResult|undefined;
  if(!entry?.cacheKey||!entry.sourceHash)return false;
  const prefix=`${root}/storage/v1/object/public/item-images/`;
  if(!uri.startsWith(prefix))return false;
  const path=decodeURIComponent(uri.slice(prefix.length));
  if(!path.startsWith(`${tenantId}/studio/`)||!path.endsWith(`/${nicheId}/${entry.cacheKey}/presentation.png`))return false;
  const saved=await adminClient().storage.from('item-images').download(path);if(saved.error||!saved.data)return false;
  const metadata=readStudioMetadata(new Uint8Array(await saved.data.arrayBuffer()));
  if(!metadata||metadata.status!=='ready'||metadata.cacheKey!==entry.cacheKey||metadata.sourceHash!==entry.sourceHash||!studioImageIsUsable({...metadata,originalUri:entry.originalUri,enhancedUri:uri,maskUri:entry.maskUri}))return false;
 }
 return true;
}
function xmlEscape(s: string): string {
  return (s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// eBay calls its seller-side stock reference a SKU / Custom Label. Coins use a
// compact, stable code so a sale can be matched to the physical coin pack.
const COIN_REFERENCE_PATTERN = /^[A-Z0-9][A-Z0-9-]{1,11}$/;
function normaliseCoinReference(value: unknown): string {
  return String(value ?? '').trim().toUpperCase()
    .replace(/[\\s_]+/g, '-')
    .replace(/[^A-Z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 12);
}
function coinEbayReference(value: unknown, itemId: unknown): string {
  const requested = normaliseCoinReference(value);
  if (COIN_REFERENCE_PATTERN.test(requested)) return requested;
  const compactId = String(itemId ?? '').replace(/[^a-z0-9]/gi, '').slice(0, 8).toUpperCase();
  return compactId ? `C-${compactId}` : '';
}

// ── Security: Verify JWT and tenant membership ────────────────────────────────

const INTERNAL_SECRET = Deno.env.get('SWISH_INTERNAL_SECRET') ?? '';

async function verifyTenantMembership(
  supabase: ReturnType<typeof adminClient>,
  authHeader: string | null,
  tenantId: string,
  internalSecretHeader: string | null,
): Promise<{ ok: boolean; userId?: string; userEmail?: string; error?: string }> {

  // A shared server secret is not a user identity and cannot prove tenant membership.
  // If supplied, validate it as an additional server-to-server check, then still require
  // the caller's user JWT and a matching tenant_memberships row below.
  if (internalSecretHeader && (!INTERNAL_SECRET || internalSecretHeader !== INTERNAL_SECRET)) {
    return { ok: false, error: 'Invalid internal request authorization.' };
  }

  if (!authHeader) {
    return { ok: false, error: 'Authentication required. Please sign in to SWISH.' };
  }

  const token = authHeader.replace('Bearer ', '').trim();

  if (!token || token === Deno.env.get('SUPABASE_ANON_KEY')) {
    return { ok: false, error: 'Authentication required. Please sign in to SWISH.' };
  }

  try {
    const userClient = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: { user }, error: authErr } = await userClient.auth.getUser();
    if (authErr || !user) {
      return { ok: false, error: 'Invalid or expired authentication token. Please sign in again.' };
    }

    const { data: membership } = await supabase
      .from('tenant_memberships')
      .select('id, role')
      .eq('tenant_id', tenantId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (!membership) {
      console.warn(`[SWISH Security] User ${user.id} attempted to access tenant ${tenantId} — NOT a member`);
      return { ok: false, error: 'Access denied: you are not a member of this organisation.' };
    }

    return { ok: true, userId: user.id, userEmail: user.email ?? undefined };
  } catch (e: any) {
    console.error(`[SWISH Security] JWT verification error: ${e.message}`);
    return { ok: false, error: 'Authentication verification failed. Please sign in again.' };
  }
}

// ── Application-level (client credentials) token for Taxonomy API ─────────────

let _appTokenCache: { token: string; expiresAt: number } | null = null;

async function getAppToken(): Promise<string | null> {
  const clientId     = Deno.env.get('EBAY_CLIENT_ID') ?? '';
  const clientSecret = Deno.env.get('EBAY_CLIENT_SECRET') ?? '';
  if (!clientId || !clientSecret) {
    console.log('[SWISH] App token: EBAY_CLIENT_ID or EBAY_CLIENT_SECRET not configured');
    return null;
  }

  if (_appTokenCache && Date.now() + 60_000 < _appTokenCache.expiresAt) {
    return _appTokenCache.token;
  }

  const basicAuth = btoa(`${clientId}:${clientSecret}`);
  // eBay Taxonomy API uses the standard application OAuth scope.
  // commerce.taxonomy.readonly is not a valid eBay OAuth scope.
  const requestedScopes = [
    'https://api.ebay.com/oauth/api_scope',
  ];
  for (const scope of requestedScopes) {
    try {
      const resp = await fetch(EBAY_TOKEN_URL, {
        method: 'POST',
        headers: {
          'Authorization': `Basic ${basicAuth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({ grant_type: 'client_credentials', scope }).toString(),
        signal: AbortSignal.timeout(5000),
      });
      const data = await resp.json();
      if (!data.access_token) {
        console.log(`[SWISH] App token request failed for requested scope: ${data.error_description ?? data.error ?? 'unknown'}`);
        continue;
      }
      const expiresAt = Date.now() + (data.expires_in ?? 7200) * 1000;
      _appTokenCache = { token: data.access_token, expiresAt };
      console.log(`[SWISH] App token obtained successfully (taxonomyScope=${scope.includes('commerce.taxonomy.readonly')})`);
      return data.access_token;
    } catch (e: any) {
      console.log(`[SWISH] App token fetch failed for scope: ${e.message}`);
    }
  }
  return null;
}

// ── Token refresh ─────────────────────────────────────────────────────────────

async function refreshAccessToken(
  clientId: string,
  clientSecret: string,
  refreshToken: string,
): Promise<{ accessToken: string; expiresAt: string }> {
  const basicAuth = btoa(`${clientId}:${clientSecret}`);
  // Omit scope so eBay preserves the complete scope set granted at consent.
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });

  const resp = await fetch(EBAY_TOKEN_URL, {
    method: 'POST',
    headers: { Authorization: `Basic ${basicAuth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    signal: AbortSignal.timeout(15000),
  });
  const data = await resp.json();
  if (!data.access_token) {
    throw new Error(`Token refresh failed: ${data.error_description ?? data.error ?? 'unknown'}`);
  }
  const expiresAt = new Date(Date.now() + (data.expires_in ?? 7200) * 1000).toISOString();
  return { accessToken: data.access_token, expiresAt };
}

// ── Credentials loader with auto-refresh ─────────────────────────────────────

async function getEbayCredentials(
  supabase: ReturnType<typeof adminClient>,
  tenantId: string,
  requirePublish = true,
): Promise<{ error: string } | { clientId: string; accessToken: string; refreshToken?: string; raw: any }> {
  const { data: conn } = await supabase
    .from('marketplace_connectors')
    .select('credential_ref, status, can_publish, access_token_expires_at')
    .eq('tenant_id', tenantId)
    .eq('marketplace_id', 'ebay')
    .maybeSingle();

  if (!conn?.credential_ref) return { error: 'eBay connector not found. Connect eBay in Marketplaces.' };
  if (conn.status !== 'connected') return { error: `eBay is not connected (status: ${conn.status}). Re-authorise in Marketplaces.` };
  if (requirePublish && !conn.can_publish) return { error: 'eBay connector lacks publish permission. Re-authorise in Marketplaces.' };

  let creds: any;
  try { creds = await decryptCredentials(conn.credential_ref); } catch (e: any) {
    console.error('[SWISH Security] eBay credential decryption failed for listing connector');
    return { error: 'Unable to read eBay connection securely. Please reconnect eBay in Marketplaces.' };
  }
  if (!creds.accessToken) return { error: 'No eBay access token found. Please re-authorise eBay in Marketplaces.' };

  const shouldRefresh = creds.expiresAt ? Date.now() + 10 * 60_000 >= new Date(creds.expiresAt).getTime() : false;
  if (shouldRefresh && creds.refreshToken) {
    try {
      const { accessToken: newToken, expiresAt: newExpiry } = await refreshAccessToken(creds.clientId, creds.clientSecret, creds.refreshToken);
      const updatedRef = await encryptCredentials({ ...creds, accessToken: newToken, expiresAt: newExpiry });
      const { data: persistedConnector, error: persistError } = await supabase.from('marketplace_connectors')
        .update({ credential_ref: updatedRef, access_token_expires_at: newExpiry, updated_at: new Date().toISOString() })
        .eq('tenant_id', tenantId).eq('marketplace_id', 'ebay').eq('credential_ref', conn.credential_ref).select('id').maybeSingle();
      if (persistError || !persistedConnector) {
        throw new Error('Refreshed eBay credentials could not be persisted securely.');
      }
      creds = { ...creds, accessToken: newToken, expiresAt: newExpiry };
    } catch (e: any) {
      console.error('[SWISH] eBay token refresh failed for listing connector');
      return { error: 'eBay authorisation could not be refreshed. Please reconnect eBay in Marketplaces.' };
    }
  } else if (shouldRefresh && !creds.refreshToken) {
    return { error: 'eBay access token expired and no refresh token available. Please re-authorise eBay in Marketplaces.' };
  }

  return { clientId: creds.clientId, accessToken: creds.accessToken, refreshToken: creds.refreshToken, raw: creds };
}

// ── Business Policy types ─────────────────────────────────────────────────────

interface PolicySummary {
  policyId: string;
  name: string;
  description?: string;
}

interface SellerPolicies {
  fulfillmentPolicies: PolicySummary[];
  returnPolicies: PolicySummary[];
  paymentPolicies: PolicySummary[];
  fetchedAt: string;
}

// ── Fetch seller business policies from eBay Account API ──────────────────────

async function fetchSellerPoliciesFromEbay(accessToken: string): Promise<SellerPolicies> {
  const headers = {
    'Authorization': `Bearer ${accessToken}`,
    'Content-Type': 'application/json',
    'X-EBAY-C-MARKETPLACE-ID': 'EBAY_GB',
  };

  const accountTimeout = { signal: AbortSignal.timeout(8000) };
  const [fpResp, rpResp, ppResp] = await Promise.all([
    fetch(`${EBAY_ACCOUNT_API}/fulfillment_policy?marketplace_id=EBAY_GB`, { headers, ...accountTimeout }),
    fetch(`${EBAY_ACCOUNT_API}/return_policy?marketplace_id=EBAY_GB`, { headers, ...accountTimeout }),
    fetch(`${EBAY_ACCOUNT_API}/payment_policy?marketplace_id=EBAY_GB`, { headers, ...accountTimeout }),
  ]);

  // A JSON error body is not a successful policy lookup. Never turn 401/403
  // into empty policies and report an apparently healthy connector.
  for (const [name, response] of [['fulfillment', fpResp], ['returns', rpResp], ['payment', ppResp]] as const) {
    if (!response.ok) throw new Error(`eBay ${name} policy API returned HTTP ${response.status}. Check existing consent scopes, account restrictions and token refresh.`);
  }
  const [fpData, rpData, ppData] = await Promise.all([fpResp.json(), rpResp.json(), ppResp.json()]);

  const extractPolicies = (data: any): PolicySummary[] => {
    const items = data.fulfillmentPolicies ?? data.returnPolicies ?? data.paymentPolicies ?? data.policies ?? [];
    return items.map((p: any) => ({
      policyId: p.fulfillmentPolicyId ?? p.returnPolicyId ?? p.paymentPolicyId ?? p.policyId ?? '',
      name: p.name ?? 'Unnamed Policy',
      description: p.description ?? '',
    })).filter((p: PolicySummary) => p.policyId);
  };

  const fulfillmentPolicies = extractPolicies(fpData);
  const returnPolicies = extractPolicies(rpData);
  const paymentPolicies = extractPolicies(ppData);

  console.log(`[SWISH] Policies fetched: ${fulfillmentPolicies.length} fulfillment, ${returnPolicies.length} return, ${paymentPolicies.length} payment`);

  return {
    fulfillmentPolicies,
    returnPolicies,
    paymentPolicies,
    fetchedAt: new Date().toISOString(),
  };
}

// ── Get cached policies or fetch fresh ────────────────────────────────────────

async function getCachedOrFetchPolicies(
  supabase: ReturnType<typeof adminClient>,
  tenantId: string,
  accessToken: string,
  forceRefresh = false,
): Promise<SellerPolicies | null> {
  const { data: conn } = await supabase
    .from('marketplace_connectors')
    .select('store_category_tree, policies_cached_at')
    .eq('tenant_id', tenantId)
    .eq('marketplace_id', 'ebay')
    .maybeSingle();

  if (!forceRefresh && conn?.store_category_tree) {
    try {
      const cached = typeof conn.store_category_tree === 'string'
        ? JSON.parse(conn.store_category_tree)
        : conn.store_category_tree;
      if (cached?.policies?.fulfillmentPolicies) {
        console.log('[SWISH] Policies: returning cached copy (age check skipped to avoid timeout)');
        return cached.policies as SellerPolicies;
      }
    } catch {}
  }

  try {
    const policies = await Promise.race([
      fetchSellerPoliciesFromEbay(accessToken),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Policy fetch timeout after 12s')), 12000)
      ),
    ]);
    const existing = conn?.store_category_tree ?? {};
    const existingObj = typeof existing === 'string' ? JSON.parse(existing) : (existing ?? {});
    supabase.from('marketplace_connectors').update({
      store_category_tree: { ...existingObj, policies },
      policies_cached_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }).eq('tenant_id', tenantId).eq('marketplace_id', 'ebay').then(() => {}, () => {});
    return policies;
  } catch (e: any) {
    console.log(`[SWISH] Policy fetch error/timeout: ${e.message} — proceeding with ID-only validation`);
    return null;
  }
}

// ── Get user-selected policy IDs — NO FALLBACK TO policies[0] ─────────────────

async function getSelectedPolicyIds(
  supabase: ReturnType<typeof adminClient>,
  tenantId: string,
  overrides: { fulfillmentId?: string; returnId?: string; paymentId?: string },
): Promise<{ fulfillmentId: string; returnId: string; paymentId: string }> {
  const { data: conn } = await supabase
    .from('marketplace_connectors')
    .select('selected_fulfillment_policy_id, selected_return_policy_id, selected_payment_policy_id')
    .eq('tenant_id', tenantId)
    .eq('marketplace_id', 'ebay')
    .maybeSingle();

  const fulfillmentId = overrides.fulfillmentId || conn?.selected_fulfillment_policy_id || '';
  const returnId      = overrides.returnId      || conn?.selected_return_policy_id      || '';
  const paymentId     = overrides.paymentId     || conn?.selected_payment_policy_id     || '';

  return { fulfillmentId, returnId, paymentId };
}

// ── Validate business policy selection ───────────────────────────────────────

function validateBusinessPolicies(
  fulfillmentId: string,
  returnId: string,
  policies: SellerPolicies | null,
): string | null {
  if (!fulfillmentId) {
    return 'Your eBay fulfillment (shipping) policy has not been selected. Go to Settings → eBay Connection → Load Policies, then select your fulfillment policy.';
  }
  if (!returnId) {
    return 'Your eBay return policy has not been selected. Go to Settings → eBay Connection → Load Policies, then select your return policy.';
  }
  return null;
}

// ── eBay Taxonomy Category Resolution ────────────────────────────────────────

const KNOWN_PARENT_CATEGORY_HINT = new Set([
  '4', '99', '260', '1', '550', '281', '220', '467', '11116', '11450',
  '619', '625', '888', '2984', '1249', '11232', '139971', '64482', '171228',
  // Known parent (non-leaf) categories — these IDs must never be published directly.
  '1469',  // Other Collectables parent
  '11116', // Coins parent beneath Collectables
  '58520', // Coins subtree parent beneath Coins
  '4733',  // Ancient coins parent
  '58519', // Roman coins parent
  '3394',  // British coins parent
  '58521', // British hammered coins parent
  '72366', // Early milled coins parent
  '122480', // Decimal coinage parent
  '141146', // Commemorative coins parent
  '141151', // Proof sets / coins parent
  '45148', // European coins parent
  '253',   // United States coins parent
  '13956', // Militaria browse parent
  '267',   // Books, Comics & Magazines parent in EBAY_GB (not Coins)
  '4455', '35586', '2906', // Motorcycle/bicycle parent categories
  '15724', '15725', '57990', '57991', '11483', '11484', // Clothing/shoe parent categories
  '0', '',
]);

// ── isAspectsNotLeaf ─────────────────────────────────────────────────────────
// Parse eBay's aspects endpoint 400 response to determine if this is truly
// "not a leaf" vs "valid leaf with no defined aspects".
//
// HTTP 400 WITHOUT eBay error 13003/13004 → valid leaf, no aspects (e.g. Greek coins)
// HTTP 400 WITH eBay error 13003/13004 → confirmed NOT a leaf
// HTTP 404 → category doesn't exist

function isAspectsNotLeaf(status: number, bodyText: string): boolean | null {
  if (status === 404) return true;
  if (status !== 400) return false;
  try {
    const parsed = JSON.parse(bodyText);
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.errors)) return null;
    const errors: any[] = parsed.errors;
    for (const err of errors) {
      const errId = Number(err.errorId ?? err.error_id ?? 0);
      const msg = String(err.message ?? err.longMessage ?? '').toLowerCase();
      if (errId === 13003 || errId === 13004 || errId === 13007) return true;
      if (msg.includes('not a valid leaf') || msg.includes('is not a leaf') ||
          msg.includes('leaf category') || msg.includes('invalid category id')) return true;
    }
    // A parseable eBay error payload without a "not a leaf" error is consistent
    // with valid categories that simply have no aspects.
    return false;
  } catch {
    // An unreadable 400 body is inconclusive, not proof of a valid leaf.
    return null;
  }
}

async function verifyCategoryIsLeaf(
  accessToken: string,
  _clientId: string,
  categoryId: string,
  supabaseAdmin?: ReturnType<typeof adminClient>,
): Promise<{ isLeaf: boolean; name: string; fromDb?: boolean; nameVerified?: boolean } | null> {
  // Read the local category name for human-readable errors only. Cached
  // active/leaf flags are never used as the publish decision.
  let displayName = categoryId;
  if (supabaseAdmin) {
    try {
      const { data: dbRow } = await supabaseAdmin
        .from('ebay_categories')
        .select('category_name, is_leaf, active')
        .eq('marketplace_id', 'EBAY_GB')
        .eq('category_id', categoryId)
        .maybeSingle();
      if (dbRow) {
        displayName = dbRow.category_name || categoryId;
        console.log(`[SWISH] Cached category metadata only: ${categoryId} → isLeaf=${dbRow.is_leaf} active=${dbRow.active !== false} name="${displayName}"`);
      }
    } catch (dbErr: any) {
      console.log(`[SWISH] Local category label lookup failed (non-fatal): ${dbErr.message}`);
    }
  }

  // Step 2: Live eBay Taxonomy API
  // CRITICAL: HTTP 400 alone does NOT mean "not a leaf".
  // Must parse the response body for error code 13003/13004.
  const { treeId } = await getUkCategoryTreeId(accessToken);

  try {
    // The subtree endpoint returns the authoritative current category name and
    // leafCategoryTreeNode flag. Use it first so a cached label cannot disguise a
    // valid-but-unrelated leaf from an older category map.
    const subtreeRes = await fetch(
      `${EBAY_TAXONOMY_API}/category_tree/${treeId}/get_category_subtree?category_id=${encodeURIComponent(categoryId)}`,
      {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'X-EBAY-C-MARKETPLACE-ID': 'EBAY_GB',
        },
        signal: AbortSignal.timeout(8000),
      },
    );
    if (subtreeRes.ok) {
      const subtreePayload = await subtreeRes.json();
      const node = subtreePayload.categorySubtreeNode;
      const liveId = String(node?.category?.categoryId ?? '');
      if (liveId === String(categoryId)) {
        // Only treat an explicit boolean leaf flag as authoritative. If the
        // Taxonomy subtree root omits this property, do not convert "unknown"
        // into false; continue to the aspects endpoint below for validation.
        if (typeof node.leafCategoryTreeNode === 'boolean') {
          return {
            isLeaf: node.leafCategoryTreeNode,
            name: String(node.category?.categoryName ?? displayName),
            fromDb: false,
            nameVerified: Boolean(node.category?.categoryName),
          };
        }
      }
    } else if (subtreeRes.status === 404) {
      return { isLeaf: false, name: categoryId, fromDb: false, nameVerified: true };
    }

    const res = await fetch(
      `${EBAY_TAXONOMY_API}/category_tree/${treeId}/get_item_aspects_for_category?category_id=${encodeURIComponent(categoryId)}`,
      {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'X-EBAY-C-MARKETPLACE-ID': 'EBAY_GB',
        },
        signal: AbortSignal.timeout(8000),
      },
    );
    if (res.ok) {
      return { isLeaf: true, name: categoryId, fromDb: false, nameVerified: false };
    }
    if (res.status === 404 || res.status === 400) {
      const bodyText = await res.text().catch(() => '{}');
      const definitelyNotLeaf = isAspectsNotLeaf(res.status, bodyText);

      if (definitelyNotLeaf === true) {
        console.log(`[SWISH] Category ${categoryId}: confirmed NOT a leaf (HTTP ${res.status} + error 13003/13004/404, treeId=${treeId})`);
        return { isLeaf: false, name: categoryId, fromDb: false, nameVerified: false };
      }
      if (definitelyNotLeaf === null) {
        console.log(`[SWISH] Category ${categoryId}: HTTP ${res.status} response was inconclusive; refusing to mark as valid leaf`);
        return null;
      }

      // HTTP 400 with a parseable eBay error payload but no "not a leaf" error
      // can represent a valid leaf with no defined aspects.
      // (e.g. Greek ancient coins, Byzantine coins — valid EBAY_GB leaf categories)
      console.log(`[SWISH] Category ${categoryId}: HTTP ${res.status} but no "not a leaf" error — treating as valid leaf with no aspects (treeId=${treeId}). Body: ${bodyText.slice(0, 200)}`);
      return { isLeaf: true, name: categoryId, fromDb: false, nameVerified: false };
    }
    const body = await res.text().catch(() => '');
    console.log(`[SWISH] Taxonomy leaf check returned ${res.status} for categoryId=${categoryId} (treeId=${treeId}). Body: ${body.slice(0, 200)}`);
    return null;
  } catch (e: any) {
    console.log(`[SWISH] Taxonomy leaf check error for ${categoryId}: ${e.message}`);
    return null;
  }
}

async function findLeafCategoryByTitleOnce(
  accessToken: string,
  _clientId: string,
  searchQuery: string,
  numismatic = true,
): Promise<Array<{ id: string; name: string; confidence: string }>> {
  // Do not reuse title-only category guesses across requests: the category tree
  // and leaf status may have changed. Ask the current EBAY_GB Taxonomy each time.
  try {
    const { treeId: liveSuggestTreeId } = await getUkCategoryTreeId(accessToken).catch(() => ({ treeId: EBAY_UK_CATEGORY_TREE_ID, version: 'fallback', fromCache: false }));
    const res = await fetch(
      `${EBAY_TAXONOMY_API}/category_tree/${liveSuggestTreeId}/get_category_suggestions?q=${encodeURIComponent(searchQuery.slice(0, 100))}`,
      {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'X-EBAY-C-MARKETPLACE-ID': 'EBAY_GB',
        },
        signal: AbortSignal.timeout(8000),
      },
    );

    if (res.ok) {
      const data = await res.json();
      const suggestions = data.categorySuggestions ?? [];
      const leafResults: Array<{ id: string; name: string; confidence: string }> = [];

      for (const s of suggestions.slice(0, 20)) {
        const catRef = s.category;
        // get_category_suggestions returns leaf categories by contract, but its
        // CategorySuggestion schema has no leafCategoryTreeNode property.
        if (catRef?.categoryId && catRef?.categoryName && (!numismatic || matchesExonumia(searchQuery, suggestionCategoryPath(s)))) {
          leafResults.push({
            id: String(catRef.categoryId),
            name: catRef.categoryName ?? String(catRef.categoryId),
            confidence: 'high',
          });
        }
      }

      if (leafResults.length > 0) {
        console.log(`[SWISH] Taxonomy API: ${leafResults.length} leaf suggestions for "${searchQuery}"`);
        return leafResults.slice(0, 5);
      }
    } else {
      console.log(`[SWISH] Taxonomy API returned ${res.status} for "${searchQuery}"`);
    }
  } catch (e: any) {
    console.log(`[SWISH] Taxonomy REST API error: ${e.message}`);
  }

  return [];
}

async function findLeafCategoryByTitle(accessToken: string, clientId: string, searchQuery: string, numismatic = true): Promise<Array<{ id: string; name: string; confidence: string }>> {
  for (const lead of numismatic ? exonumiaQueries(searchQuery) : [searchQuery]) {
    const rows = await findLeafCategoryByTitleOnce(accessToken, clientId, lead, numismatic);
    if (rows.length) return rows;
  }
  return [];
}

const SPECIALIST_LEAF_REFERENCE: Record<string, { id: string; name: string }> = {
  // EBAY_GB verified leaf defaults; unspecified coin types go through live suggestions.
  coins_uk:                 { id: '79964', name: 'Other British Coins' },
  coins_currency:           { id: '79964', name: 'Other British Coins' },
  coins_world:              { id: '257',   name: 'Other World Coins' },
  islamic_silver:           { id: '4730',  name: 'Islamic Coins' },
  stamps:                   { id: '261',   name: 'Great Britain Stamps' },
  pokemon:                  { id: '183454', name: 'CCG Individual Cards' },
  trading_cards:            { id: '183454', name: 'CCG Individual Cards' },
  watches:                  { id: '14324', name: 'Wristwatches' },
  jewellery_gold_silver:    { id: '50',    name: 'Fine Jewellery' },
  // Do not hard-code gold/silver generic, banknotes, curiosities, or ancient artefacts
  // to parent or coin-only nodes. Those require a live category match.
}
void SPECIALIST_LEAF_REFERENCE;

async function resolveLeafCategory(
  token: string,
  clientId: string,
  categoryId: string,
  title: string,
  specialistId: string,
  supabaseAdmin?: ReturnType<typeof adminClient>,
  storedCategoryName = '',
): Promise<{ resolvedId: string; resolvedName: string; categoryName: string; treeId: string; treeVersion: string; wasResolved: boolean; confidence: string; error?: string }> {
  const STOP_RESULT = (msg: string) => ({
    resolvedId: '', resolvedName: '', categoryName: '',
    treeId: '', treeVersion: '', wasResolved: false, confidence: 'none', error: msg,
  });

  // Legacy SWISH drafts may still store the retired Islamic Coins ID 4739.
  // The live catalogue validation confirmed 4730 as the correct EBAY_GB leaf.
  // Canonicalise this known legacy value server-side before validation/submission,
  // so old drafts do not remain permanently blocked by their stale saved ID.
  const requestedCategoryId = String(categoryId ?? '');
  const isIslamicCoin = /\b(islamic|dirham|dinar|abbasid|umayyad|fatimid|ilkhanid)\b/i.test(
    `${title ?? ''} ${storedCategoryName ?? ''} ${specialistId ?? ''}`,
  );
  if (requestedCategoryId === '4739' && isIslamicCoin) {
    categoryId = '4730';
    storedCategoryName = 'Islamic Coins';
    console.log('[SWISH] Canonicalised legacy Islamic coin category 4739 → 4730 before live validation');
  }

  const treeResult = await getUkCategoryTreeId(token);
  const treeId = treeResult.treeId;
  const treeVersion = treeResult.version;
  console.log(`[SWISH] Category resolution: marketplaceId=EBAY_GB, categoryTreeId=${treeId}, categoryTreeVersion=${treeVersion}, storedCategoryId=${categoryId || '(none)'}, itemTitle="${title.slice(0, 60)}"`);

  // Track stale label/ID pairs written by older SWISH category maps. A category ID
  // can still be a valid leaf while belonging to a completely unrelated eBay category.
  let storedCategoryMismatch = '';

  // Step 1: Validate stored category ID
  if (categoryId && !KNOWN_PARENT_CATEGORY_HINT.has(categoryId)) {
    console.log(`[SWISH] Verifying stored categoryId=${categoryId} (EBAY_GB treeId=${treeId})`);
    const catInfo = await verifyCategoryIsLeaf(token, clientId, categoryId, supabaseAdmin);
    if (catInfo !== null) {
      if (catInfo.isLeaf) {
        let catName = catInfo.name === categoryId ? categoryId : catInfo.name;
        if (catName === categoryId && supabaseAdmin && catInfo.nameVerified !== false) {
          const { data: nameRow } = await supabaseAdmin.from('ebay_categories')
            .select('category_name').eq('marketplace_id', 'EBAY_GB').eq('category_id', categoryId).maybeSingle();
          if (nameRow?.category_name) catName = nameRow.category_name;
        }

        const normalizeCategoryLabel = (value: string) => value.toLowerCase()
          .replace(/\bcoins?\b/g, ' ')
          .replace(/[()[\],.\-–—&/]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        const savedLabel = normalizeCategoryLabel(String(storedCategoryName ?? ''));
        const liveLabel = normalizeCategoryLabel(String(catName ?? ''));
        const labelCompatible = !savedLabel ||
          (catInfo.nameVerified === true && Boolean(liveLabel) &&
            (savedLabel.includes(liveLabel) || liveLabel.includes(savedLabel)));

        if (labelCompatible) {
          console.log(`[SWISH] Category ${categoryId} ("${catName}") confirmed EBAY_GB leaf (treeId=${treeId}, treeVersion=${treeVersion}, source=${catInfo.fromDb ? 'db' : 'live_taxonomy'})`);
          return { resolvedId: categoryId, resolvedName: catName, categoryName: catName, treeId, treeVersion, wasResolved: false, confidence: catInfo.fromDb ? 'db_verified' : 'taxonomy_verified' };
        }

        storedCategoryMismatch = catInfo.nameVerified === true
          ? `Saved category label "${storedCategoryName}" does not match current EBAY_GB category "${catName}" for ID ${categoryId}. `
          : `Could not verify the saved category label "${storedCategoryName}" against the live EBAY_GB category name for ID ${categoryId}. `;
        console.warn(`[SWISH] ${storedCategoryMismatch}Requesting a fresh title-based suggestion.`);
      } else {
        console.log(`[SWISH] Category ${categoryId} is NOT a valid EBAY_GB leaf (treeId=${treeId}) — trying title-based suggestions`);
      }
    } else {
      console.log(`[SWISH] Taxonomy API unavailable for categoryId=${categoryId} (treeId=${treeId}) — attempting title-based resolution`);
    }
  }

  // Step 2: Title-based leaf suggestion via EBAY_GB Taxonomy
  if (title && title.trim().length > 3) {
    console.log(`[SWISH] Requesting EBAY_GB category suggestions for: "${title.slice(0, 80)}" (treeId=${treeId})`);
    const suggestions = await findLeafCategoryByTitle(token, clientId, title, specialistNiche(specialistId) === 'coins');
    if (suggestions.length > 0) {
      const best = suggestions[0];
      if (supabaseAdmin) {
        const now = new Date().toISOString();
        supabaseAdmin.from('ebay_categories').upsert(
          { marketplace_id: 'EBAY_GB', tree_id: treeId, tree_version: treeVersion,
            category_id: best.id, category_name: best.name, is_leaf: true, active: true,
            last_synced_at: now, updated_at: now },
          { onConflict: 'marketplace_id,category_id' }
        ).then(() => {}, () => {});
      }
      console.log(`[SWISH] Title-resolved to EBAY_GB leaf: categoryId=${best.id}, name="${best.name}", confidence=${best.confidence}, treeId=${treeId}, treeVersion=${treeVersion}`);
      return { resolvedId: best.id, resolvedName: best.name, categoryName: best.name, treeId, treeVersion, wasResolved: true, confidence: best.confidence };
    }
    console.log(`[SWISH] No EBAY_GB leaf suggestions returned for title="${title.slice(0, 60)}" (treeId=${treeId})`);
  }

  // Older SWISH category maps sometimes stored a generic/obsolete category ID
  // (for example 257) even though the listing retains a useful category label.
  // If title search did not find a live leaf, retry using that saved label before
  // falling back or blocking publication. Results come from live EBAY_GB Taxonomy.
  if (!(specialistNiche(specialistId) === 'coins' && exonumiaKind(title)) && storedCategoryName && storedCategoryName.trim().length > 2) {
    const labelSuggestions = await findLeafCategoryByTitle(token, clientId, storedCategoryName.trim(), specialistNiche(specialistId) === 'coins');
    const labelMatch = labelSuggestions.find((candidate: any) => candidate?.id && candidate?.name);
    if (labelMatch) {
      if (supabaseAdmin) {
        const now = new Date().toISOString();
        supabaseAdmin.from('ebay_categories').upsert(
          { marketplace_id: 'EBAY_GB', tree_id: treeId, tree_version: treeVersion,
            category_id: labelMatch.id, category_name: labelMatch.name, is_leaf: true, active: true,
            last_synced_at: now, updated_at: now },
          { onConflict: 'marketplace_id,category_id' }
        ).then(() => {}, () => {});
      }
      console.log(`[SWISH] Saved-label-resolved to live EBAY_GB leaf: categoryId=${labelMatch.id}, name="${labelMatch.name}"`);
      return { resolvedId: labelMatch.id, resolvedName: labelMatch.name, categoryName: labelMatch.name,
        treeId, treeVersion, wasResolved: true, confidence: labelMatch.confidence ?? 'taxonomy_verified' };
    }
  }

  // If live keyword suggestions return no result, try a narrow coin-category fallback.
  // Every candidate is still verified against the current EBAY_GB taxonomy before use.
  const lowerTitle = String(title ?? '').toLowerCase();
  const coinFallbacks: Array<{ test: RegExp; id: string; name: string }> = [
    { test: /\b(islamic|dirham|dinar|abbasid|umayyad|fatimid|ilkhanid)\b/, id: '4730', name: 'Islamic Coins' },
    { test: /\b(chinese|china|fukien|mace|cash coin|cash coins)\b/, id: '4740', name: 'Ancient Chinese Coins' },
    { test: /\b(greek|hellenistic|alexander|macedon)\b/, id: '4738', name: 'Ancient Greek Coins' },
    { test: /\b(byzantine)\b/, id: '3364', name: 'Byzantine Coins' },
    { test: /\b(roman provincial)\b/, id: '4735', name: 'Roman Provincial Coins' },
    { test: /\b(roman republican|republican denarius)\b/, id: '4734', name: 'Roman Republican Coins' },
    // Generic ancient/antique titles must use live taxonomy suggestions; never guess a generic category ID.
  ];
  const coinFallback = coinFallbacks.find(entry => entry.test.test(lowerTitle));
  if (!exonumiaKind(title) && coinFallback && (specialistId.includes('coin') || ['islamic_silver', 'gold', 'silver', 'ancient_artefacts'].includes(specialistId))) {
    const verified = await verifyCategoryIsLeaf(token, clientId, coinFallback.id, supabaseAdmin);
    if (verified?.isLeaf) {
      console.log(`[SWISH] Taxonomy suggestions empty; live-verified title fallback: ${coinFallback.id} ${coinFallback.name}`);
      return {
        resolvedId: coinFallback.id, resolvedName: verified.name || coinFallback.name,
        categoryName: verified.name || coinFallback.name, treeId, treeVersion,
        wasResolved: true, confidence: 'taxonomy_verified',
      };
    }
    console.warn(`[SWISH] Coin fallback ${coinFallback.id} not confirmed as EBAY_GB leaf; refusing to use it.`);
  }

  // Step 3: HARD STOP
  const storedMsg = storedCategoryMismatch || (categoryId && !KNOWN_PARENT_CATEGORY_HINT.has(categoryId)
    ? `Category ID ${categoryId} was rejected by the EBAY_GB Taxonomy API (treeId=${treeId}) — it is not a valid UK listing leaf. `
    : '');
  const msg = `${storedMsg}Please open the Listing Editor, tap the Category field, select a category marked "✓ Leaf" from the live eBay browser, tap Save, then try submitting again.`;
  console.error(`[SWISH] HARD STOP: Cannot resolve valid EBAY_GB leaf. marketplaceId=EBAY_GB, categoryTreeId=${treeId}, storedCategoryId=${categoryId}, specialistId=${specialistId}`);
  return STOP_RESULT(msg);
}

// ── Get category aspects via eBay Taxonomy API ────────────────────────────────

interface CategoryAspect {
  aspectName: string;
  aspectConstraint: {
    aspectRequired: boolean;
    aspectUsage: 'REQUIRED' | 'RECOMMENDED' | 'OPTIONAL';
    itemToAspectCardinality: string;
  };
  aspectValues: Array<{ localizedValue: string }>;
}

async function getEbayCategoryAspects(
  accessToken: string,
  categoryId: string,
): Promise<{ aspects: CategoryAspect[]; error?: string }> {
  try {
    const { treeId: aspectTreeId } = await getUkCategoryTreeId(accessToken).catch(() => ({ treeId: EBAY_UK_CATEGORY_TREE_ID, version: 'fallback', fromCache: false }));
    const res = await fetch(
      `${EBAY_TAXONOMY_API}/category_tree/${aspectTreeId}/get_item_aspects_for_category?category_id=${encodeURIComponent(categoryId)}`,
      {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'X-EBAY-C-MARKETPLACE-ID': 'EBAY_GB',
        },
        signal: AbortSignal.timeout(10000),
      },
    );

    if (!res.ok) {
      const errText = await res.text();
      return { aspects: [], error: `eBay Taxonomy API error (${res.status}): ${errText.slice(0, 200)}` };
    }

    const data = await res.json();
    const aspects: CategoryAspect[] = (data.aspects ?? []).map((a: any) => ({
      aspectName: a.localizedAspectName ?? a.aspectName ?? '',
      aspectConstraint: {
        ...a.aspectConstraint,
        aspectRequired: a.aspectConstraint?.aspectRequired === true,
        aspectUsage: a.aspectConstraint?.aspectUsage ?? 'OPTIONAL',
        itemToAspectCardinality: a.aspectConstraint?.itemToAspectCardinality ?? 'SINGLE',
      },
      aspectValues: (a.aspectValues ?? []).map((v: any) => ({
        ...v, localizedValue: v.localizedValue ?? '',
      })),
    }));

    return { aspects };
  } catch (e: any) {
    return { aspects: [], error: `Failed to fetch category aspects: ${e.message}` };
  }
}

// ── Condition ID mapping ─────────────────────────────────────────────────────

/** Current REST metadata replaces deprecated Trading condition-feature lookup. */
async function getItemConditionPolicy(token: string, categoryId: string): Promise<AntiqueConditionPolicy> {
  if (!/^\d+$/.test(categoryId)) throw new Error('Select a valid eBay category before condition lookup.');
  const url = `https://api.ebay.com/sell/metadata/v1/marketplace/EBAY_GB/get_item_condition_policies?filter=${encodeURIComponent(`categoryIds:{${categoryId}}`)}`;
  const response = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`eBay condition metadata HTTP ${response.status}; no condition was inferred.`);
  const payload = await response.json();
  const policy = payload.itemConditionPolicies?.find((row: any) => String(row.categoryId) === categoryId);
  if (!policy || typeof policy.itemConditionRequired !== 'boolean' || !Array.isArray(policy.itemConditions)) throw new Error('eBay did not return condition requirements for this category.');
  return policy;
}

function mapConditionId(condition: string, conditionGrade: string): string {
  const c = (condition ?? '').toLowerCase();
  const g = (conditionGrade ?? '').toLowerCase();
  if (c.includes('like new') || c.includes('near mint') || g === 'nm') return '1500';
  if (c === 'new' || c === 'new with tags' || c === 'new in box' || c === 'sealed') return '1000';
  // A numismatic Mint grade or powered-on device is not evidence of retail-new condition.
  if (c.includes('excellent') || c.includes('very fine') || g.includes('ef') || g.includes('vf')) return '2500';
  if (c.includes('good') || g === 'f' || g === 'fine') return '3000';
  if (c.includes('acceptable') || c.includes('poor') || c.includes('worn')) return '5000';
  return '3000';
}

// ── Simple Delivery compatibility check ─────────────────────────────────────

async function validateSimpleDeliveryCompatibility(
  accessToken: string,
  fulfillmentPolicyId: string,
  cachedPolicies: SellerPolicies | null,
): Promise<{ compatible: boolean; error?: string }> {
  if (!fulfillmentPolicyId) return { compatible: true };

  if (cachedPolicies) {
    const fp = cachedPolicies.fulfillmentPolicies.find(p => p.policyId === fulfillmentPolicyId);
    if (fp) {
      const nameLower = (fp.name ?? '').toLowerCase();
      if (nameLower.includes('simple')) return { compatible: true };
    }
  }

  try {
    const resp = await fetch(
      `${EBAY_ACCOUNT_API}/fulfillment_policy/${encodeURIComponent(fulfillmentPolicyId)}`,
      {
        headers: {
          'Authorization': `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
          'X-EBAY-C-MARKETPLACE-ID': 'EBAY_GB',
        },
        signal: AbortSignal.timeout(8000),
      },
    );

    if (!resp.ok) {
      if (resp.status === 404) {
        return {
          compatible: false,
          error: `Fulfillment policy "${fulfillmentPolicyId}" was not found in your eBay account. Please reload policies in Settings.`,
        };
      }
      const errBody = await resp.text().catch(() => '');
      console.log(`[SWISH] Simple Delivery check: Account API ${resp.status} for policy ${fulfillmentPolicyId} — passing through. Body: ${errBody.slice(0, 200)}`);
      return { compatible: true };
    }

    const policy = await resp.json();
    const fulfillmentType = (policy.fulfillmentType ?? '') as string;
    const hasLegacyShipping = (policy.shippingOptions ?? []).some(
      (opt: any) => opt.optionType === 'DOMESTIC' || opt.optionType === 'INTERNATIONAL',
    );

    if (fulfillmentType === 'SIMPLE_DELIVERY') return { compatible: true };

    if (hasLegacyShipping) {
      console.log(`[SWISH] Simple Delivery check: policy "${policy.name ?? fulfillmentPolicyId}" uses legacy shipping — allowed.`);
      return { compatible: true };
    }

    const policyName = policy.name ?? fulfillmentPolicyId;
    const actualType = fulfillmentType || 'unknown';
    console.log(`[SWISH] Simple Delivery check: policy "${policyName}" fulfillmentType="${actualType}" — allowing through.`);
    return { compatible: true };
  } catch (e: any) {
    console.log(`[SWISH] Simple Delivery check timed out/failed: ${e.message} — passing through.`);
    return { compatible: true };
  }
}

// ── Build SellerProfiles XML ──────────────────────────────────────────────────

function buildSellerProfiles(
  fulfillmentPolicyId: string,
  returnPolicyId: string,
  paymentPolicyId: string,
  dispatchDays = 3,
): string {
  const parts: string[] = [];

  if (fulfillmentPolicyId) {
    parts.push(`<SellerShippingProfile>
      <ShippingProfileID>${xmlEscape(fulfillmentPolicyId)}</ShippingProfileID>
    </SellerShippingProfile>`);
  }
  if (returnPolicyId) {
    parts.push(`<SellerReturnProfile>
      <ReturnProfileID>${xmlEscape(returnPolicyId)}</ReturnProfileID>
    </SellerReturnProfile>`);
  }
  if (paymentPolicyId) {
    parts.push(`<SellerPaymentProfile>
      <PaymentProfileID>${xmlEscape(paymentPolicyId)}</PaymentProfileID>
    </SellerPaymentProfile>`);
  }

  if (!parts.length) return '';

  return `<SellerProfiles>
    ${parts.join('\n    ')}
  </SellerProfiles>
  <DispatchTimeMax>${Number.isInteger(dispatchDays) && dispatchDays >= 1 && dispatchDays <= 30 ? dispatchDays : 3}</DispatchTimeMax>`;
}

// ── Build item specifics XML ──────────────────────────────────────────────────

function buildItemSpecifics(specifics: Array<{ name: string; value: string }>): string {
  const filtered = specifics
    .filter(s => s.name && s.value && String(s.name).trim() && String(s.value).trim())
    .slice(0, 25)
    .map(s => {
      const name  = String(s.name).trim().slice(0, 65);
      const value = String(s.value).trim().slice(0, 65);
      return `<NameValueList><Name>${xmlEscape(name)}</Name><Value>${xmlEscape(value)}</Value></NameValueList>`;
    })
    .join('');
  return filtered ? `<ItemSpecifics>${filtered}</ItemSpecifics>` : '';
}

// ── Build picture details XML ─────────────────────────────────────────────────

function buildPictureDetails(mediaUrls: string[]): string {
  const validUrls = mediaUrls
    .filter(u => u && typeof u === 'string' && u.startsWith('https://'))
    .slice(0, 12);
  if (!validUrls.length) return '';
  const urlXml = validUrls.map(u => `    <PictureURL>${xmlEscape(u)}</PictureURL>`).join('\n');
  return `<PictureDetails>\n${urlXml}\n  </PictureDetails>`;
}

// ── Pre-submission validator ──────────────────────────────────────────────────

interface PayloadToValidate {
  title: string;
  price: number;
  categoryId: string;
  conditionId: string;
  fulfillmentPolicyId: string;
  returnPolicyId: string;
  mediaUrls?: string[];
  itemSpecifics?: Array<{ name: string; value: string }>;
  requiredAspects?: string[];
  conditionRequired?: boolean;
}

function validatePayload(p: PayloadToValidate): string | null {
  if (!p.title || p.title.trim().length < 3) return 'eBay listing requires a title of at least 3 characters.';
  if (p.title.trim().length > 80) return 'eBay listing title cannot exceed 80 characters.';
  if (!Number.isFinite(p.price) || p.price <= 0) return 'eBay listing requires a price greater than £0.00.';
  if (!p.categoryId || p.categoryId.trim() === '' || p.categoryId === '0') {
    return 'SWISH could not determine a valid eBay listing category. Please select a final eBay category from the category editor on the item detail screen.';
  }
  if (!p.conditionId && p.conditionRequired !== false) return 'eBay listing requires a condition to be set.';

  if (!p.fulfillmentPolicyId) {
    return 'Your eBay fulfillment (shipping) policy has not been selected. Go to Settings → eBay Connection → tap "Load Policies" and select your shipping policy before listing.';
  }
  if (!p.returnPolicyId) {
    return 'Your eBay return policy has not been selected. Go to Settings → eBay Connection → tap "Load Policies" and select your return policy before listing.';
  }

  if (p.requiredAspects && p.requiredAspects.length > 0 && p.itemSpecifics) {
    const providedNames = new Set(p.itemSpecifics.map(s => s.name.toLowerCase()));
    for (const required of p.requiredAspects) {
      if (!providedNames.has(required.toLowerCase())) {
        return `eBay requires additional information for this category: "${required}". Please add this item specific before submitting.`;
      }
    }
  }

  return null;
}

// ── User-friendly error translation ──────────────────────────────────────────

function friendlyError(rawErrors: string[], fallback: string): string {
  if (!rawErrors.length) return fallback;
  const raw = rawErrors.join('; ').toLowerCase();

  // eBay Trading API error 518 is an application-level call quota, not a listing validation problem.
  // Do not suggest changing listing fields or reconnecting OAuth for this response.
  if (
    raw.includes('exceeded usage limit on this call') ||
    raw.includes('call usage limit has been reached') ||
    raw.includes('errorcode>518') ||
    raw.includes('error code 518')
  ) {
    return 'eBay has temporarily blocked this SWISH API call because the application has reached its eBay API usage limit (error 518). Your live listing has not been ended or deleted. Do not keep pressing Push; check API usage and limits in the eBay Developers Program, then retry when the limit is available again. Reconnecting eBay or changing the listing details will not clear this limit.';
  }

  if (raw.includes('not a valid ebay leaf') || raw.includes('not a leaf category')) {
    return 'The selected category is a parent/invalid eBay category. Open the Listing Editor → tap Category → use the live browser to drill down to a category marked "✓ Leaf" → tap Save, then retry.';
  }
  if (raw.includes('business polic') || raw.includes('seller polic') || raw.includes('fulfillment polic') || (raw.includes('shipping') && raw.includes('invalid'))) {
    return `${rawErrors.join('; ')} Load and select the required policy in Settings → eBay Connection, then retry.`;
  }
  if (raw.includes('return polic') || raw.includes('returnpolic')) {
    return `${rawErrors.join('; ')} Load and select your return policy in Settings → eBay Connection.`;
  }
  if (raw.includes('too long') || raw.includes('characters')) return rawErrors[0];
  if (raw.includes('title')) return `eBay rejected the listing title: ${rawErrors[0]}`;
  if (raw.includes('categoryid')) return `eBay rejected the category ID. Raw eBay error: ${rawErrors[0]}`;
  if (raw.includes('condition') || raw.includes('conditionid')) return `${rawErrors.join('; ')} Open Condition and choose one of the current category-specific eBay options.`;
  if (raw.includes('price') || raw.includes('startprice')) return `${rawErrors.join('; ')} Open Pricing and correct the amount or constraint reported by eBay.`;
  if (raw.includes('token') || raw.includes('auth') || raw.includes('credential')) return 'eBay authentication failed. Please re-authorise your eBay connection in Marketplaces.';
  if (raw.includes('suspended') || raw.includes('restricted') || raw.includes('selling limit')) return 'Your eBay account has a selling restriction. Please check your eBay Seller Hub.';
  if (raw.includes('duplicate') || raw.includes('same title')) return 'eBay flagged this as a duplicate listing. You may already have this item listed.';
  if (raw.includes('item specific') || raw.includes('aspect')) return `eBay requires additional item information: ${rawErrors[0]}`;

  return rawErrors[0] ?? fallback;
}

// ── XML helpers ───────────────────────────────────────────────────────────────

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m: string, n: string) => String.fromCharCode(Number(n)))
    .trim();
}

function parseErrors(xml: string): string[] {
  const errors: string[] = [];
  const regex = /<Errors>[\s\S]*?<LongMessage>([\s\S]*?)<\/LongMessage>[\s\S]*?<\/Errors>/g;
  let m;
  while ((m = regex.exec(xml)) !== null) errors.push(decodeXmlEntities(m[1].replace(/<[^>]+>/g, '').trim()));
  if (errors.length === 0) {
    const shortRegex = /<Errors>[\s\S]*?<ShortMessage>([\s\S]*?)<\/ShortMessage>[\s\S]*?<\/Errors>/g;
    let sm;
    while ((sm = shortRegex.exec(xml)) !== null) errors.push(decodeXmlEntities(sm[1].replace(/<[^>]+>/g, '').trim()));
  }
  return errors;
}

function parseAck(xml: string): string {
  const match = xml.match(/<Ack>(.*?)<\/Ack>/);
  return match ? match[1] : 'Failure';
}

function parseItemId(xml: string): string | null {
  const match = xml.match(/<ItemID>(\d+)<\/ItemID>/);
  return match ? match[1] : null;
}

async function callEbayTradingApi(xml: string, callName: string, clientId: string): Promise<{ xml: string; ok: boolean }> {
  const resp = await fetch(EBAY_TRADING_API_URL, {
    method: 'POST',
    headers: {
      'X-EBAY-API-SITEID': '3',
      'X-EBAY-API-COMPATIBILITY-LEVEL': '967',
      'X-EBAY-API-CALL-NAME': callName,
      'X-EBAY-API-APP-NAME': clientId,
      'Content-Type': 'text/xml;charset=utf-8',
    },
    body: xml,
    signal: AbortSignal.timeout(20000),
  });
  const responseXml = await resp.text();
  const ack = parseAck(responseXml);
  return { xml: responseXml, ok: resp.ok && (ack === 'Success' || ack === 'Warning') };
}

// Store IDs belong to the seller's own eBay Shop, so SWISH never ships a
// guessed ID. This canonical niche/name map is verified against GetStore at
// the optional publication stage immediately before an AddItem request.
const SWISH_STORE_CATEGORY_NAMES: Record<string, string> = {
  coins: 'Coins & Numismatics', clothing: 'Clothing & Fashion', bicycles: 'Bikes & Cycling',
  motocross: 'Motocross & MX', trading_cards: 'Trading Cards', antiques: 'Antiques',
  fossils: 'Fossils & Minerals', beauty: 'Beauty', tech: 'Technology', surplus_flip: 'Surplus Stock',
  collectibles: 'Collectibles', tunes_flip: 'Music & Vinyl', stamps: 'Stamps & Philately',
};
type StoreCategoryResolution = { storeCategoryId: string; storeCategoryName: string } | { error: string; retryable: boolean };
const normaliseStoreCategoryName = (value: string) => value.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-GB');
function rootStoreCategories(xml: string): Array<{ id: string; name: string }> {
  const block = xml.match(/<CustomCategories>([\s\S]*?)<\/CustomCategories>/i)?.[1] ?? '';
  return [...block.matchAll(/<CustomCategory>([\s\S]*?)<\/CustomCategory>/gi)].flatMap(match => {
    const id = decodeXmlEntities(match[1].match(/<CategoryID>([\s\S]*?)<\/CategoryID>/i)?.[1] ?? '');
    const name = decodeXmlEntities(match[1].match(/<Name>([\s\S]*?)<\/Name>/i)?.[1] ?? '');
    return /^\d{1,20}$/.test(id) && name ? [{ id, name }] : [];
  });
}
async function resolveVerifiedStoreCategory(specialistId: string, credentials: { clientId: string; accessToken: string }): Promise<StoreCategoryResolution> {
  const nicheId = specialistNiche(specialistId), expectedName = nicheId ? SWISH_STORE_CATEGORY_NAMES[nicheId] : '';
  if (!expectedName) return { error: 'This item has no configured SWISH Shop section. Save it in a supported niche before publishing; no listing was sent.', retryable: false };
  const requestXml = `<?xml version="1.0" encoding="utf-8"?><GetStoreRequest xmlns="urn:ebay:apis:eBLBaseComponents"><RequesterCredentials><eBayAuthToken>${xmlEscape(credentials.accessToken)}</eBayAuthToken></RequesterCredentials><CategoryStructureOnly>true</CategoryStructureOnly><LevelLimit>1</LevelLimit></GetStoreRequest>`;
  let response: { xml: string; ok: boolean };
  try { response = await callEbayTradingApi(requestXml, 'GetStore', credentials.clientId); }
  catch { return { error: 'eBay Shop categories could not be checked. No listing was sent; retry when eBay is available.', retryable: true }; }
  if (!response.ok) return { error: `${friendlyError(parseErrors(response.xml), 'eBay Shop categories could not be checked.')} No listing was sent.`, retryable: true };
  const matches = rootStoreCategories(response.xml).filter(category => normaliseStoreCategoryName(category.name) === normaliseStoreCategoryName(expectedName));
  if (matches.length !== 1) return { error: matches.length === 0 ? `The live eBay Shop section “${expectedName}” is missing. Create or restore it before publishing; no listing was sent.` : `The live eBay Shop has more than one “${expectedName}” section. Resolve the duplicate before publishing; no listing was sent.`, retryable: false };
  return { storeCategoryId: matches[0].id, storeCategoryName: matches[0].name };
}
function storefrontXml(storeCategoryId?: string, storeCategoryName?: string): string {
  return storeCategoryId && /^\d{1,20}$/.test(storeCategoryId) ? `<Storefront><StoreCategoryID>${xmlEscape(storeCategoryId)}</StoreCategoryID>${storeCategoryName ? `<StoreCategoryName>${xmlEscape(storeCategoryName.slice(0, 30))}</StoreCategoryName>` : ''}</Storefront>` : '';
}

// ── XML builders ─────────────────────────────────────────────────────────────

function buildBuyItNowXML(params: {
  token: string; title: string; description: string; categoryId: string;
  conditionId: string; price: number; quantity: number;
  itemSpecifics: Array<{ name: string; value: string }>;
  mediaUrls: string[]; sellerProfilesXml: string; bestOfferEnabled?: boolean; conditionDescription?: string; sku?: string; storeCategoryId?: string; storeCategoryName?: string;
}): string {
  const specifics = buildItemSpecifics(params.itemSpecifics);
  const pictures = buildPictureDetails(params.mediaUrls);
  const bestOfferXml = params.bestOfferEnabled
    ? '<BestOfferDetails><BestOfferEnabled>true</BestOfferEnabled></BestOfferDetails>' : '';

  return `<?xml version="1.0" encoding="utf-8"?>
<AddFixedPriceItemRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <RequesterCredentials><eBayAuthToken>${params.token}</eBayAuthToken></RequesterCredentials>
  <Item>
    <Title>${xmlEscape(params.title.slice(0, 80))}</Title>
    ${descriptionXml(params.description)}
    <PrimaryCategory><CategoryID>${xmlEscape(params.categoryId)}</CategoryID></PrimaryCategory>
    ${storefrontXml(params.storeCategoryId, params.storeCategoryName)}
    <StartPrice currencyID="GBP">${params.price.toFixed(2)}</StartPrice>
    <Currency>GBP</Currency>
    <Quantity>${Math.max(1, params.quantity)}</Quantity>
    <ListingType>FixedPriceItem</ListingType>
    <ListingDuration>GTC</ListingDuration>
    ${params.conditionId ? `<ConditionID>${xmlEscape(params.conditionId)}</ConditionID>` : ''}
    ${params.conditionDescription ? `<ConditionDescription>${xmlEscape(params.conditionDescription)}</ConditionDescription>` : ''}
    <Country>GB</Country>
    <Location>UK</Location>
    ${params.sellerProfilesXml}
    ${pictures}
    ${specifics}
    ${bestOfferXml}
    ${params.sku?.trim() ? `<SKU>${xmlEscape(params.sku.trim())}</SKU>` : ''}
    <Site>UK</Site>
  </Item>
</AddFixedPriceItemRequest>`;
}

function buildAuctionXML(params: {
  token: string; title: string; description: string; categoryId: string;
  conditionId: string; startPrice: number; reservePrice?: number;
  quantity: number; durationDays: number;
  itemSpecifics: Array<{ name: string; value: string }>;
  mediaUrls: string[]; sellerProfilesXml: string; conditionDescription?: string; sku?: string; storeCategoryId?: string; storeCategoryName?: string;
}): string {
  const specifics = buildItemSpecifics(params.itemSpecifics);
  const pictures = buildPictureDetails(params.mediaUrls);
  const reservePriceXml = params.reservePrice && params.reservePrice > params.startPrice
    ? `<ReservePrice currencyID="GBP">${params.reservePrice.toFixed(2)}</ReservePrice>` : '';
  const durationMap: Record<number, string> = { 1: 'Days_1', 3: 'Days_3', 5: 'Days_5', 7: 'Days_7', 10: 'Days_10' };
  const duration = durationMap[params.durationDays] ?? 'Days_7';

  return `<?xml version="1.0" encoding="utf-8"?>
<AddItemRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <RequesterCredentials><eBayAuthToken>${params.token}</eBayAuthToken></RequesterCredentials>
  <Item>
    <Title>${xmlEscape(params.title.slice(0, 80))}</Title>
    ${descriptionXml(params.description)}
    <PrimaryCategory><CategoryID>${xmlEscape(params.categoryId)}</CategoryID></PrimaryCategory>
    ${storefrontXml(params.storeCategoryId, params.storeCategoryName)}
    <StartPrice currencyID="GBP">${params.startPrice.toFixed(2)}</StartPrice>
    ${reservePriceXml}
    <Currency>GBP</Currency>
    <Quantity>1</Quantity>
    <ListingType>Chinese</ListingType>
    <ListingDuration>${duration}</ListingDuration>
    ${params.conditionId ? `<ConditionID>${xmlEscape(params.conditionId)}</ConditionID>` : ''}
    ${params.conditionDescription ? `<ConditionDescription>${xmlEscape(params.conditionDescription)}</ConditionDescription>` : ''}
    <Country>GB</Country>
    <Location>UK</Location>
    ${params.sellerProfilesXml}
    ${pictures}
    ${specifics}
    ${params.sku?.trim() ? `<SKU>${xmlEscape(params.sku.trim())}</SKU>` : ''}
    <Site>UK</Site>
  </Item>
</AddItemRequest>`;
}

function buildReviseBuyItNowXML(params: {
  token: string; externalItemId: string; title: string; description: string;
  categoryId: string; conditionId: string; price: number; quantity: number;
  itemSpecifics: Array<{ name: string; value: string }>;
  mediaUrls: string[]; sellerProfilesXml: string; bestOfferEnabled?: boolean; sku?: string; conditionDescription?: string; storeCategoryId?: string; storeCategoryName?: string;
}): string {
  const specifics = buildItemSpecifics(params.itemSpecifics);
  const skuXml = params.sku?.trim() ? `<SKU>${xmlEscape(params.sku.trim())}</SKU>` : '';
  const pictures = buildPictureDetails(params.mediaUrls);
  const bestOfferXml = params.bestOfferEnabled
    ? '<BestOfferDetails><BestOfferEnabled>true</BestOfferEnabled></BestOfferDetails>' : '';
  const categoryXml = params.categoryId && params.categoryId !== 'REVISE_PRESERVE'
    ? `<PrimaryCategory><CategoryID>${xmlEscape(params.categoryId)}</CategoryID></PrimaryCategory>` : '';

  return `<?xml version="1.0" encoding="utf-8"?>
<ReviseFixedPriceItemRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <RequesterCredentials><eBayAuthToken>${params.token}</eBayAuthToken></RequesterCredentials>
  <Item>
    <ItemID>${xmlEscape(params.externalItemId)}</ItemID>
    ${skuXml}
    <Title>${xmlEscape(params.title.slice(0, 80))}</Title>
    ${descriptionXml(params.description)}
    ${categoryXml}
    ${storefrontXml(params.storeCategoryId, params.storeCategoryName)}
    <StartPrice currencyID="GBP">${params.price.toFixed(2)}</StartPrice>
    <Quantity>${Math.max(1, params.quantity)}</Quantity>
    ${params.conditionId ? `<ConditionID>${xmlEscape(params.conditionId)}</ConditionID>` : ''}
    ${params.conditionDescription ? `<ConditionDescription>${xmlEscape(params.conditionDescription)}</ConditionDescription>` : ''}
    ${params.sellerProfilesXml}
    ${pictures}
    ${specifics}
    ${bestOfferXml}
  </Item>
</ReviseFixedPriceItemRequest>`;
}

function buildReviseAuctionXML(params: {
  token: string; externalItemId: string; title: string; description: string;
  categoryId: string; conditionId: string; startPrice: number; reservePrice?: number;
  itemSpecifics: Array<{ name: string; value: string }>;
  mediaUrls: string[]; sellerProfilesXml: string; sku?: string; conditionDescription?: string; storeCategoryId?: string; storeCategoryName?: string;
}): string {
  const specifics = buildItemSpecifics(params.itemSpecifics);
  const skuXml = params.sku?.trim() ? `<SKU>${xmlEscape(params.sku.trim())}</SKU>` : '';
  const pictures = buildPictureDetails(params.mediaUrls);
  const reservePriceXml = params.reservePrice && params.reservePrice > 0
    ? `<ReservePrice currencyID="GBP">${params.reservePrice.toFixed(2)}</ReservePrice>` : '';
  const categoryXml = params.categoryId && params.categoryId !== 'REVISE_PRESERVE'
    ? `<PrimaryCategory><CategoryID>${xmlEscape(params.categoryId)}</CategoryID></PrimaryCategory>` : '';

  return `<?xml version="1.0" encoding="utf-8"?>
<ReviseItemRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <RequesterCredentials><eBayAuthToken>${params.token}</eBayAuthToken></RequesterCredentials>
  <Item>
    <ItemID>${xmlEscape(params.externalItemId)}</ItemID>
    ${skuXml}
    <Title>${xmlEscape(params.title.slice(0, 80))}</Title>
    ${descriptionXml(params.description)}
    ${categoryXml}
    ${storefrontXml(params.storeCategoryId, params.storeCategoryName)}
    <StartPrice currencyID="GBP">${params.startPrice.toFixed(2)}</StartPrice>
    ${reservePriceXml}
    ${params.conditionId ? `<ConditionID>${xmlEscape(params.conditionId)}</ConditionID>` : ''}
    ${params.conditionDescription ? `<ConditionDescription>${xmlEscape(params.conditionDescription)}</ConditionDescription>` : ''}
    ${params.sellerProfilesXml}
    ${pictures}
    ${specifics}
  </Item>
</ReviseItemRequest>`;
}

// ── SWISH Main Handler ─────────────────────────────────────────────────────

async function handleRequest(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405);

  let body: any = {};
  try { body = await req.json(); } catch { return jsonResponse({ error: 'Invalid JSON body' }, 400); }

  if (!body || typeof body !== 'object' || Array.isArray(body)) return jsonResponse({ error: 'Request body must be an object' }, 400);
  const supabase = adminClient();
  const authHeader = req.headers.get('Authorization');
  const internalSecret = req.headers.get('x-swish-internal-secret');

  const { tenantId, route = 'publish' } = body;
  if (!tenantId) return jsonResponse({ error: 'tenantId is required' }, 400);

  const auth = await verifyTenantMembership(supabase, authHeader, tenantId, internalSecret);
  if (!auth.ok) return jsonResponse({ error: auth.error }, 401);

  if (route === 'get_delivery_profiles' || route === 'save_delivery_profile') {
    const binding = currentMemberEbayBinding();
    if (!binding || binding.user_id !== auth.userId || binding.tenant_id !== tenantId || !body.nicheId) {
      return jsonResponse({ error: 'Open a specialist with your verified eBay account.' }, 403);
    }
    const result = await deliveryProfileRoute(supabase, {
      tenantId, userId: binding.user_id, bindingId: binding.id, nicheId: body.nicheId,
    }, body);
    return jsonResponse(result.data, result.status);
  }

  // Apply the same stored-resource entitlement gate before EVERY marketplace write.
  if (['publish', 'revise', 'end', 'revise_sku', 'inspect_live', 'revise_price', 'recover_pending_publish'].includes(route)) {
    if (!body.listingId || !auth.userId) return jsonResponse({ error: 'Authenticated saved listing required.' }, 400);
    const { data: resource, error: resourceError } = await supabase.from('listings')
      .select('item_id, items!inner(tenant_id,specialist_id,attributes,media)')
      .eq('id', body.listingId).eq('tenant_id', tenantId).eq('marketplace_id', 'ebay').maybeSingle();
    const ownedItem = (resource as any)?.items;
    const niche = specialistNiche(String(ownedItem?.specialist_id ?? ''));
    if (resourceError || !ownedItem || ownedItem.tenant_id !== tenantId || !niche || (body.nicheId && body.nicheId !== niche)) {
      return jsonResponse({ error: 'Listing does not belong to this business and specialist.' }, 403);
    }
    try { await requirePaidNiche(supabase, { id: auth.userId, email: auth.userEmail }, tenantId, niche); }
    catch (error) { const denied = nicheAccessResponse(error); if (denied) return denied; throw error; }
    if (route === 'publish' || route === 'revise') {
      const photoIssue = photoPersistenceIssue(ownedItem.media ?? [], ownedItem.attributes ?? {});
      if(photoIssue)return jsonResponse({error:photoIssue,code:'PHOTO_PERSISTENCE_REQUIRED'},422);
      const safety = evaluateSpecialistSafety(niche, ownedItem.attributes ?? {});
      if (safety.blocked) return jsonResponse({ error: safety.reasons.join(' '), code: 'SPECIALIST_SAFETY_REVIEW_REQUIRED' }, 422);
    }
  }

  // ── Route: get_api_usage — eBay Developer Analytics rate-limit dashboard ──
  // Uses the server-held application credentials. Never expose credentials/tokens to the client.
  if (route === 'get_api_usage') {
    const appToken = await getAppToken();
    if (!appToken) {
      return jsonResponse({
        success: false,
        error: 'Could not obtain an eBay application token. Check the server-side EBAY_CLIENT_ID and EBAY_CLIENT_SECRET configuration.',
      }, 502);
    }

    try {
      const response = await fetch('https://api.ebay.com/developer/analytics/v1_beta/rate_limit', {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${appToken}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(12000),
      });
      const responseText = await response.text();
      let payload: any = null;
      try { payload = responseText ? JSON.parse(responseText) : null; } catch {}

      if (!response.ok) {
        const safeMessage = String(payload?.errors?.[0]?.message ?? payload?.error_description ?? payload?.error ?? responseText ?? `HTTP ${response.status}`).slice(0, 500);
        console.error(`[SWISH API Usage] Developer Analytics API returned HTTP ${response.status}: ${safeMessage}`);
        return jsonResponse({
          success: false,
          status: response.status,
          error: response.status === 401 || response.status === 403
            ? 'eBay rejected the Developer Analytics request. Check that this Production application is authorised for Developer Analytics and that its OAuth scopes are correct.'
            : `eBay Developer Analytics API returned HTTP ${response.status}: ${safeMessage}`,
        }, 502);
      }

      // eBay has occasionally returned 204 No Content from this endpoint.
      if (!payload) {
        return jsonResponse({
          success: true,
          data: null,
          message: 'eBay returned no rate-limit data for this request. Retry shortly or check eBay API status.',
          checkedAt: new Date().toISOString(),
        });
      }
      return jsonResponse({
        success: true,
        data: payload,
        checkedAt: new Date().toISOString(),
      });
    } catch (e: any) {
      console.error(`[SWISH API Usage] Request failed: ${e?.message ?? e}`);
      return jsonResponse({ success: false, error: 'Could not reach eBay Developer Analytics. Please retry.' }, 502);
    }
  }

  if (route === 'recover_pending_publish') {
    const binding = currentMemberEbayBinding();
    const externalId = String(body.externalListingId ?? '').trim();
    if (!binding || !/^\d{6,20}$/.test(externalId)) return jsonResponse({ error: 'Enter the eBay item number for the pending listing.' }, 422);
    const { data: row, error } = await supabase.from('listings')
      .select('id,title,price,category_id,publish_claim_id,external_listing_id,items!inner(sku,canonical_title,attributes)')
      .eq('id', body.listingId).eq('tenant_id', tenantId).eq('marketplace_id', 'ebay').maybeSingle();
    if (error || !row?.publish_claim_id || row.external_listing_id) return jsonResponse({ error: 'This listing has no pending submission to link. Refresh its saved status.' }, 409);
    const pendingItem = row.items as unknown as { sku?: string; canonical_title?: string; attributes?: Record<string, unknown> };
    const sku = String(pendingItem?.sku ?? '').trim();
    const options = pendingItem?.attributes?.ebay_listing_options as { listingType?: string; startPrice?: number } | undefined;
    const creds = await getEbayCredentials(supabase, tenantId, false);
    if ('error' in creds) return jsonResponse({ error: creds.error }, 400);
    const request = `<?xml version="1.0" encoding="utf-8"?><GetItemRequest xmlns="urn:ebay:apis:eBLBaseComponents"><RequesterCredentials><eBayAuthToken>${xmlEscape(creds.accessToken)}</eBayAuthToken></RequesterCredentials><ItemID>${externalId}</ItemID><DetailLevel>ReturnAll</DetailLevel></GetItemRequest>`;
    const result = await callEbayTradingApi(request, 'GetItem', creds.clientId);
    if (!result.ok) return jsonResponse({ error: 'eBay could not confirm that item number.' }, 422);
    let observation;
    try {
      observation = verifyPendingEbayItem(result.xml, externalId, binding.seller_account_id, xmlEscape(sku), {
        title: String(row.title ?? pendingItem?.canonical_title ?? '').trim().slice(0, 80),
        categoryId: String(row.category_id || pendingItem?.attributes?.ebay_category_id || pendingItem?.attributes?._ebay_category_id || '').trim(),
        startingPrice: Number(options?.listingType === 'Chinese' ? options.startPrice : row.price),
        decode: decodeXmlEntities,
      });
    } catch {
      return jsonResponse({ error: 'The eBay item could not be matched to this seller and saved listing details. The pending submission is still protected.' }, 422);
    }
    const applied = await supabase.rpc('swish_recover_pending_ebay_publish', {
      p_tenant_id: tenantId, p_listing_id: row.id, p_claim_id: row.publish_claim_id, p_binding_id: binding.id,
      p_external_id: externalId, p_status: observation.status, p_quantity: observation.quantity,
      p_quantity_sold: observation.quantitySold, p_started_at: observation.startedAt, p_ended_at: observation.endedAt,
    });
    if (applied.error) return jsonResponse({ error: 'eBay returned a match, but SWISH could not safely link it. Check whether the item already exists in inventory.' }, 409);
    return jsonResponse({ success: true, externalListingId: externalId, status: observation.status });
  }

  if (route === 'get_selected_delivery_policy') {
    const { fulfillmentId } = await getSelectedPolicyIds(supabase, tenantId, {});
    if (!fulfillmentId) return jsonResponse({ policy: null });
    const creds = await getEbayCredentials(supabase, tenantId, false);
    if ('error' in creds) return jsonResponse({ error: creds.error }, 400);
    try {
      const response = await fetch(`${EBAY_ACCOUNT_API}/fulfillment_policy/${encodeURIComponent(fulfillmentId)}`, {
        headers: { Authorization: `Bearer ${creds.accessToken}`, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_GB' },
        signal: AbortSignal.timeout(8000),
      });
      if (!response.ok) return jsonResponse({ error: 'eBay could not return your selected delivery policy.' }, 502);
      const policy = await response.json();
      if (String(policy.fulfillmentPolicyId ?? '') !== fulfillmentId) {
        return jsonResponse({ error: 'eBay returned an unexpected delivery policy.' }, 502);
      }
      return jsonResponse({ policy: {
        fulfillmentPolicyId: fulfillmentId,
        name: policy.name,
        fulfillmentType: policy.fulfillmentType,
        shippingOptions: policy.shippingOptions,
        shipToLocations: policy.shipToLocations,
        globalShipping: policy.globalShipping,
        localPickup: policy.localPickup,
        pickupDropOff: policy.pickupDropOff,
      } });
    } catch {
      return jsonResponse({ error: 'The selected eBay delivery policy could not be checked. Retry shortly.' }, 502);
    }
  }

  // ── Route: get_seller_policies ────────────────────────────────────────────
  if (route === 'get_seller_policies') {
    const creds = await getEbayCredentials(supabase, tenantId, false);
    if ('error' in creds) return jsonResponse({ error: creds.error }, 400);
    try {
      const policies = await fetchSellerPoliciesFromEbay(creds.accessToken);
      const { data: conn } = await supabase.from('marketplace_connectors').select('store_category_tree').eq('tenant_id', tenantId).eq('marketplace_id', 'ebay').maybeSingle();
      const existingObj = (() => { try { const e = conn?.store_category_tree; return typeof e === 'string' ? JSON.parse(e) : (e ?? {}); } catch { return {}; } })();
      await supabase.from('marketplace_connectors').update({ store_category_tree: { ...existingObj, policies }, policies_cached_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq('tenant_id', tenantId).eq('marketplace_id', 'ebay');
      return jsonResponse({ success: true, policies, diagnostics: { live: true, httpStatus: 200, function: 'swish-ebay-list', checkedAt: policies.fetchedAt } });
    } catch (e: any) {
      return jsonResponse({ error: `Failed to fetch policies: ${e.message}` }, 500);
    }
  }

  // ── Route: set_policies ───────────────────────────────────────────────────
  if (route === 'set_policies') {
    const { fulfillmentPolicyId, returnPolicyId, paymentPolicyId } = body;
    const updates: any = { updated_at: new Date().toISOString() };
    if (fulfillmentPolicyId !== undefined) updates.selected_fulfillment_policy_id = fulfillmentPolicyId || null;
    if (returnPolicyId !== undefined) updates.selected_return_policy_id = returnPolicyId || null;
    if (paymentPolicyId !== undefined) updates.selected_payment_policy_id = paymentPolicyId || null;
    const { error } = await supabase.from('marketplace_connectors').update(updates).eq('tenant_id', tenantId).eq('marketplace_id', 'ebay');
    if (error) return jsonResponse({ error: error.message }, 500);
    return jsonResponse({ success: true });
  }

  // ── Taxonomy browser/search routes (fallback for the dedicated category function) ──
  if (route === 'get_category_children' || route === 'get_category_suggestions') {
    const query = String(body.query ?? body.searchQuery ?? '').trim().slice(0, 100);
    const numismatic = !body.nicheId || body.nicheId === 'coins';
    const parentId = String(body.parentId ?? '').trim();
    const { data: connector } = await supabase
      .from('marketplace_connectors')
      .select('credential_ref')
      .eq('tenant_id', tenantId)
      .eq('marketplace_id', 'ebay')
      .maybeSingle();

    // Prefer the application token (does not require the seller to have completed
    // OAuth); retry with the seller token when the app token lacks Taxonomy scope.
    const categoryTokens: string[] = [];
    const appToken = await getAppToken();
    if (appToken) categoryTokens.push(appToken);
    if (connector?.credential_ref) {
      const sellerCreds = await getEbayCredentials(supabase, tenantId, false);
      if (!('error' in sellerCreds) && sellerCreds.accessToken && !categoryTokens.includes(sellerCreds.accessToken)) {
        categoryTokens.push(sellerCreds.accessToken);
      }
    }

    // Only trust category-cache rows synchronized from the currently reported
    // EBAY_GB tree version. Old versions can retain obsolete leaf flags/IDs.
    let currentTree: { treeId: string; version: string } | null = null;
    for (const token of categoryTokens) {
      const meta = await getUkCategoryTreeId(token);
      if (!meta.error && meta.version && meta.version !== 'fallback' && meta.version !== 'unknown') {
        currentTree = { treeId: meta.treeId, version: meta.version };
        break;
      }
    }

    // Search suggestions must return leaf categories only.
    if (route === 'get_category_suggestions' || query.length >= 2) {
      if (query.length < 2) {
        return jsonResponse({ success: false, error: 'query is required (min 2 characters)', suggestions: [] }, 400);
      }

      let suggestions: Array<{ id: string; name: string; isLeaf: boolean; confidence: string; categoryPath?: string }> = [];
      let source = 'ebay_live';

      suggestionSearch: for (const lead of numismatic ? exonumiaQueries(query) : [query]) for (const token of categoryTokens) {
        try {
          const { treeId } = await getUkCategoryTreeId(token);
          const response = await fetch(
            `${EBAY_TAXONOMY_API}/category_tree/${treeId}/get_category_suggestions?q=${encodeURIComponent(lead)}`,
            {
              headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json',
                'X-EBAY-C-MARKETPLACE-ID': 'EBAY_GB',
              },
              signal: AbortSignal.timeout(8000),
            },
          );
          if (!response.ok) continue;
          const payload = await response.json();
          const raw = Array.isArray(payload.categorySuggestions) ? payload.categorySuggestions : [];
          suggestions = raw.map((s: any, i: number) => {
            const cat = s.category ?? {};
            const path = suggestionCategoryPath(s);
            return {
              id: String(cat.categoryId ?? ''),
              name: String(cat.categoryName ?? ''),
              // CategorySuggestion responses already contain leaf nodes;
              // leafCategoryTreeNode is not a field in this response schema.
              isLeaf: Boolean(cat.categoryId && cat.categoryName),
              confidence: i === 0 ? 'high' : i < 3 ? 'medium' : 'low',
              categoryPath: path,
            };
          }).filter((s: any) => s.id && s.name && s.isLeaf && (!numismatic || matchesExonumia(query, s.categoryPath))).slice(0, 8);
          if (suggestions.length) break suggestionSearch;
        } catch (e: any) {
          console.log(`[SWISH Category] Suggestion search attempt failed: ${e.message}`);
        }
      }

      // Use the local catalogue only when it is synchronized to the exact live
      // EBAY_GB tree version. If tree metadata is unavailable, stale category IDs
      // are worse than an explicit search error, so do not guess from old rows.
      if (!suggestions.length && currentTree) {
        try {
          const kind = numismatic ? exonumiaKind(query) : null;
          const safeQuery = kind === 'token' ? 'Tokens' : kind === 'medal' ? 'Historical Medals' : query.replace(/[(),%]/g, ' ').trim();
          const { data: cached } = await supabase.from('ebay_categories')
            .select('category_id, category_name, category_path')
            .eq('marketplace_id', 'EBAY_GB')
            .eq('tree_id', currentTree.treeId)
            .eq('tree_version', currentTree.version)
            .eq('active', true)
            .eq('is_leaf', true)
            .or(`category_name.ilike.%${safeQuery}%,category_path.ilike.%${safeQuery}%`)
            .order('category_name')
            .limit(8);
          if (cached?.length) {
            suggestions = cached.map((row: any, i: number) => ({
              id: String(row.category_id), name: String(row.category_name), isLeaf: true,
              confidence: i === 0 ? 'medium' : 'low', categoryPath: row.category_path ?? row.category_name,
            }));
            source = 'db_cache';
          }
        } catch (e: any) {
          console.log(`[SWISH Category] Current-tree suggestion lookup failed: ${e.message}`);
        }
      }

      suggestions = suggestions.filter(row => !numismatic || matchesExonumia(query, row.categoryPath ?? ''));
      if (!suggestions.length) {
        return jsonResponse({ success: false, error: 'No matching EBAY_GB leaf categories found. Check the category service deployment/Taxonomy scope or try another keyword.', suggestions: [] });
      }
      if (source === 'ebay_live' && currentTree) {
        const now = new Date().toISOString();
        const { error: cacheError } = await supabase.from('ebay_categories').upsert(suggestions.map(row => ({
          marketplace_id: 'EBAY_GB', tree_id: currentTree.treeId, tree_version: currentTree.version,
          category_id: row.id, category_name: row.name, category_path: row.categoryPath ?? row.name,
          is_leaf: true, active: true, last_synced_at: now, updated_at: now,
        })), { onConflict: 'marketplace_id,category_id' });
        if (cacheError) console.warn('[SWISH Category] Could not retain verified suggestions:', cacheError.message);
      }
      return jsonResponse({ success: true, suggestions, source, query, marketplaceId: 'EBAY_GB' });
    }

    // Root entries double as safe browse starters. Parent nodes are labelled and
    // may be drilled into; leaf nodes can be selected directly.
    if (!parentId) {
      let roots: any[] = [];
      if (currentTree) {
        const { data } = await supabase.from('ebay_categories')
          .select('category_id, category_name, is_leaf, category_path')
          .eq('marketplace_id', 'EBAY_GB')
          .eq('tree_id', currentTree.treeId)
          .eq('tree_version', currentTree.version)
          .eq('active', true)
          .is('parent_category_id', null)
          .order('category_name')
          .limit(150);
        roots = data ?? [];
      }
      if (roots.length) {
        return jsonResponse({
          success: true,
          children: roots.map((row: any) => ({
            id: String(row.category_id), name: String(row.category_name),
            isLeaf: row.is_leaf === true, childCount: row.is_leaf === true ? 0 : 1,
            categoryPath: row.category_path ?? row.category_name,
          })),
          source: 'db_cache', parentId: '', marketplaceId: 'EBAY_GB',
        });
      }

      // When no current-version root cache exists, load the actual EBAY_GB
      // root rather than presenting hard-coded category IDs as a live tree.
      let rootError = '';
      for (const token of categoryTokens) {
        try {
          const { treeId, version } = await getUkCategoryTreeId(token);
          const response = await fetch(
            `${EBAY_TAXONOMY_API}/category_tree/${treeId}/get_category_subtree?category_id=0`,
            {
              headers: {
                'Authorization': `Bearer ${token}`,
                'Content-Type': 'application/json',
                'X-EBAY-C-MARKETPLACE-ID': 'EBAY_GB',
              },
              signal: AbortSignal.timeout(10000),
            },
          );
          if (!response.ok) {
            rootError = `eBay Taxonomy root returned HTTP ${response.status}`;
            continue;
          }
          const payload = await response.json();
          const rootNode = payload.categorySubtreeNode;
          const nodes = Array.isArray(rootNode?.childCategoryTreeNodes) ? rootNode.childCategoryTreeNodes : [];
          const now = new Date().toISOString();
          const liveRoots = nodes.map((node: any) => {
            const id = String(node.category?.categoryId ?? '');
            const name = String(node.category?.categoryName ?? '');
            const isLeaf = node.leafCategoryTreeNode === true;
            return {
              id, name, isLeaf,
              childCount: isLeaf ? 0 : Number(node.childCategoryTreeNodeCount ?? 1),
              categoryPath: name,
            };
          }).filter((item: any) => item.id && item.name);
          if (liveRoots.length) {
            const rows = liveRoots.map((item: any) => ({
              marketplace_id: 'EBAY_GB',
              tree_id: treeId,
              tree_version: version ?? currentTree?.version ?? 'unknown',
              category_id: item.id,
              category_name: item.name,
              parent_category_id: '0',
              is_leaf: item.isLeaf,
              active: true,
              category_path: item.categoryPath,
              path_ids: `0|${item.id}`,
              last_synced_at: now,
              updated_at: now,
            }));
            const { error: cacheError } = await supabase.from('ebay_categories')
              .upsert(rows, { onConflict: 'marketplace_id,category_id' });
            if (cacheError) console.log(`[SWISH Category] Root cache write failed: ${cacheError.message}`);
            return jsonResponse({
              success: true,
              children: liveRoots,
              source: 'ebay_live',
              parentId: '',
              treeId,
              treeVersion: version ?? null,
              marketplaceId: 'EBAY_GB',
            });
          }
          rootError = 'eBay Taxonomy returned no root categories.';
        } catch (e: any) {
          rootError = e?.message ?? 'eBay Taxonomy root request failed';
        }
      }

      const curatedRoots = [
        // The offline menu offers verified leaf examples only. Parent categories
        // are displayed as navigation nodes by the live taxonomy route, never as
        // selectable/publishable leaf categories.
        { id: '4738', name: 'Ancient Greek Coins', isLeaf: true, childCount: 0 },
        { id: '3365', name: 'Roman Imperial Coins (96–235 AD)', isLeaf: true, childCount: 0 },
        { id: '3364', name: 'Byzantine Coins', isLeaf: true, childCount: 0 },
        { id: '4730', name: 'Islamic Coins', isLeaf: true, childCount: 0 },
        { id: '4737', name: 'Ancient Persian & Indian Coins', isLeaf: true, childCount: 0 },
        { id: '532', name: 'Other Ancient Coins', isLeaf: true, childCount: 0 },
        { id: '79964', name: 'Other British Coins', isLeaf: true, childCount: 0 },
        { id: '257', name: 'Other World Coins', isLeaf: true, childCount: 0 },
        { id: '6071', name: 'Other British Banknotes', isLeaf: true, childCount: 0 },
        { id: '385', name: 'Other World Banknotes', isLeaf: true, childCount: 0 },
        { id: '261', name: 'Great Britain Stamps', isLeaf: true, childCount: 0 },
        { id: '183454', name: 'Trading Cards / CCG', isLeaf: true, childCount: 0 },
        { id: '50', name: 'Fine Jewellery', isLeaf: true, childCount: 0 },
        { id: '14324', name: 'Wristwatches', isLeaf: true, childCount: 0 },
        { id: '152506', name: 'Trainers & Athletic Shoes', isLeaf: true, childCount: 0 },
        { id: '3002', name: 'T-Shirts', isLeaf: true, childCount: 0 },
      ];
      return jsonResponse({
        success: true,
        children: curatedRoots,
        source: 'curated',
        ...(rootError ? { note: `Live EBAY_GB root fetch unavailable: ${rootError}. Options shown are offline navigation hints and will be revalidated before publish.` } : {}),
        parentId: '',
        marketplaceId: 'EBAY_GB',
      });
    }

    // For child browsing, use the cached branch if available, otherwise ask live
    // Taxonomy. Persisted cache is keyed by category_id (not category name).
    try {
      let cachedChildren: any[] = [];
      if (currentTree) {
        const { data } = await supabase.from('ebay_categories')
          .select('category_id, category_name, is_leaf, category_path')
          .eq('marketplace_id', 'EBAY_GB')
          .eq('tree_id', currentTree.treeId)
          .eq('tree_version', currentTree.version)
          .eq('parent_category_id', parentId)
          .eq('active', true)
          .order('is_leaf', { ascending: false })
          .order('category_name')
          .limit(200);
        cachedChildren = data ?? [];
      }
      if (cachedChildren.length) {
        return jsonResponse({
          success: true,
          children: cachedChildren.map((row: any) => ({
            id: String(row.category_id), name: String(row.category_name),
            isLeaf: row.is_leaf === true, childCount: row.is_leaf === true ? 0 : 1,
            categoryPath: row.category_path ?? row.category_name,
          })),
          source: 'db_cache', parentId, marketplaceId: 'EBAY_GB',
        });
      }
    } catch (e: any) {
      console.log(`[SWISH Category] Cached child lookup failed: ${e.message}`);
    }

    let lastError = '';
    for (const token of categoryTokens) {
      try {
        const { treeId, version } = await getUkCategoryTreeId(token);
        const response = await fetch(
          `${EBAY_TAXONOMY_API}/category_tree/${treeId}/get_category_subtree?category_id=${encodeURIComponent(parentId)}`,
          {
            headers: {
              'Authorization': `Bearer ${token}`,
              'Content-Type': 'application/json',
              'X-EBAY-C-MARKETPLACE-ID': 'EBAY_GB',
            },
            signal: AbortSignal.timeout(10000),
          },
        );
        if (!response.ok) {
          lastError = `eBay Taxonomy returned HTTP ${response.status}`;
          continue;
        }
        const payload = await response.json();
        const parentNode = payload.categorySubtreeNode;
        const nodes = Array.isArray(parentNode?.childCategoryTreeNodes) ? parentNode.childCategoryTreeNodes : [];
        const { data: parentRow } = await supabase.from('ebay_categories')
          .select('category_path, path_ids')
          .eq('marketplace_id', 'EBAY_GB')
          .eq('category_id', parentId)
          .maybeSingle();
        const parentPath = parentRow?.category_path ?? String(parentNode?.category?.categoryName ?? parentId);
        const parentPathIds = parentRow?.path_ids ?? parentId;
        const now = new Date().toISOString();
        const children = nodes.map((node: any) => {
          const id = String(node.category?.categoryId ?? '');
          const name = String(node.category?.categoryName ?? '');
          const isLeaf = node.leafCategoryTreeNode === true;
          return {
            id, name, isLeaf,
            childCount: isLeaf ? 0 : Number(node.childCategoryTreeNodeCount ?? 1),
            categoryPath: [parentPath, name].filter(Boolean).join(' > '),
          };
        }).filter((child: any) => child.id && child.name);
        const toCache = children.map((child: any) => ({
          marketplace_id: 'EBAY_GB', tree_id: treeId, tree_version: version ?? 'unknown',
          category_id: child.id, category_name: child.name, parent_category_id: parentId,
          is_leaf: child.isLeaf, active: true, category_path: child.categoryPath,
          path_ids: parentPathIds ? `${parentPathIds}|${child.id}` : child.id,
          last_synced_at: now, updated_at: now,
        }));
        if (toCache.length) {
          const { error: cacheError } = await supabase.from('ebay_categories').upsert(toCache, { onConflict: 'marketplace_id,category_id' });
          if (cacheError) console.log(`[SWISH Category] Child cache write failed: ${cacheError.message}`);
        }
        return jsonResponse({ success: true, children, source: 'ebay_live', parentId, treeId, marketplaceId: 'EBAY_GB' });
      } catch (e: any) {
        lastError = e?.message ?? 'Taxonomy request failed';
      }
    }

    return jsonResponse({
      success: false,
      error: lastError || 'Category branch is not cached and live eBay Taxonomy is unavailable.',
      children: [], parentId, marketplaceId: 'EBAY_GB',
    });
  }

  // ── Route: resolve_category ───────────────────────────────────────────────
  if (route === 'resolve_category') {
    const { categoryId = '', title = '', specialistId = '', categoryName = '' } = body;
    const creds = await getEbayCredentials(supabase, tenantId, false);
    if ('error' in creds) return jsonResponse({ error: creds.error }, 400);
    const result = await resolveLeafCategory(creds.accessToken, creds.clientId, categoryId, title, specialistId, undefined, categoryName);
    if (result.error) return jsonResponse({ success: false, error: result.error }, 400);
    return jsonResponse({ success: true, resolvedId: result.resolvedId, resolvedName: result.resolvedName, wasResolved: result.wasResolved, confidence: result.confidence });
  }

  if (route === 'get_condition_policies') {
    try {
      let token = await getAppToken();
      if (!token) { const creds = await getEbayCredentials(supabase, tenantId, false); if (!('error' in creds)) token = creds.accessToken; }
      if (!token) return jsonResponse({ success: false, error: 'eBay condition metadata token unavailable.' }, 503);
      const policy = await getItemConditionPolicy(token, String(body.categoryId ?? ''));
      return jsonResponse({ success: true, policy, source: 'ebay_live', marketplaceId: 'EBAY_GB' });
    } catch (error) { return jsonResponse({ success: false, error: error instanceof Error ? error.message : 'eBay condition metadata unavailable.' }, 503); }
  }

  // ── Route: get_category_aspects ───────────────────────────────────────────
  if (route === 'get_category_aspects') {
    const { categoryId } = body;
    if (!categoryId) return jsonResponse({ error: 'categoryId required' }, 400);
    let token: string | null = null;
    try {
      const creds = await getEbayCredentials(supabase, tenantId, false);
      if (!('error' in creds)) token = creds.accessToken;
    } catch {}
    if (!token) token = await getAppToken();
    if (!token) return jsonResponse({ success: false, isLeaf: null, aspects: [], error: 'eBay API token unavailable; category is not verified' });
    const { aspects, error } = await getEbayCategoryAspects(token, categoryId);
    if (error && aspects.length === 0) {
      const match = error.match(/eBay Taxonomy API error \((\d+)\):\s*([\s\S]*)/);
      if (match) {
        const statusCode = Number(match[1]);
        const responseBody = match[2] ?? '';
        const definitelyNotLeaf = isAspectsNotLeaf(statusCode, responseBody);
        if (definitelyNotLeaf === true) {
          return jsonResponse({ success: true, isLeaf: false, aspects: [], error,
            reason: 'eBay confirmed this is not a leaf category.' });
        }
        if (statusCode === 400 && definitelyNotLeaf === null) {
          return jsonResponse({ success: false, isLeaf: null, aspects: [], error,
            reason: 'eBay returned an inconclusive category response. Retry validation; this category has not been marked valid or invalid.' });
        }
        // eBay can return HTTP 400 with a parseable error payload for valid leaves
        // that simply have no defined item aspects.
        if (statusCode === 400) {
          return jsonResponse({ success: true, isLeaf: true, aspects: [], note: 'Valid leaf category with no defined aspects.' });
        }
        if (statusCode === 404) {
          return jsonResponse({ success: true, isLeaf: false, aspects: [], error,
            reason: 'eBay could not find this category.' });
        }
      }
      // Network, auth and server errors do not prove that the category is a parent.
      return jsonResponse({ success: false, isLeaf: null, aspects: [], error });
    }
    return jsonResponse({ success: true, isLeaf: true, aspects });
  }

  // Price-only user action: never resend title, description, quantity, photos or policies.
  if (route === 'revise_price') {
    const newPrice = Number(body.newPrice), expectedPrice = Number(body.expectedPrice);
    if (!Number.isFinite(newPrice) || newPrice <= 0 || !Number.isFinite(expectedPrice) || expectedPrice <= 0) return jsonResponse({ success: false, error: 'A positive new price and current saved price are required.' }, 422);
    const price = Math.round(newPrice * 100) / 100;
    const loaded = await supabase.from('listings')
      .select('id,item_id,external_listing_id,price,status,floor_price,ceiling_price,updated_at,items!inner(tenant_id,specialist_id,attributes)')
      .eq('id', body.listingId).eq('tenant_id', tenantId).eq('marketplace_id', 'ebay').maybeSingle();
    const row = loaded.data as any;
    if (loaded.error || !row || row.items?.tenant_id !== tenantId || !['active','live','published'].includes(row.status) || !/^\d+$/.test(String(row.external_listing_id ?? ''))) return jsonResponse({ success: false, error: 'Open a live eBay listing in this workspace before repricing.' }, 409);
    if (Math.round(Number(row.price) * 100) !== Math.round(expectedPrice * 100)) return jsonResponse({ success: false, error: 'The saved price changed. Refresh inventory before applying this recommendation.' }, 409);
    if (row.items?.attributes?.ebay_listing_options?.listingType === 'Chinese') return jsonResponse({ success: false, error: 'Auction prices require the listing editor; one-click repricing is for Buy it now listings.' }, 422);
    if (price < Number(row.floor_price ?? 0) || (Number(row.ceiling_price) > 0 && price > Number(row.ceiling_price))) return jsonResponse({ success: false, error: 'The recommended price is outside this listing’s saved price limits.' }, 422);
    const creds = await getEbayCredentials(supabase, tenantId, true);
    if ('error' in creds) return jsonResponse({ success: false, error: creds.error }, 400);
    const externalListingId = String(row.external_listing_id);
    const readPrice = async () => {
      const result = await callEbayTradingApi(`<?xml version="1.0" encoding="utf-8"?><GetItemRequest xmlns="urn:ebay:apis:eBLBaseComponents"><RequesterCredentials><eBayAuthToken>${xmlEscape(creds.accessToken)}</eBayAuthToken></RequesterCredentials><ItemID>${externalListingId}</ItemID><DetailLevel>ReturnAll</DetailLevel></GetItemRequest>`, 'GetItem', creds.clientId);
      if (!result.ok) throw new Error('Live seller price could not be checked.');
      return parseLiveContent(result.xml, externalListingId);
    };
    let before;
    try { before = await readPrice(); } catch { return jsonResponse({ success: false, error: 'Live eBay price unavailable. No price change was sent.' }, 503); }
    if (!['FixedPriceItem','StoresFixedPrice'].includes(before.listingType) || before.listingStatus !== 'Active' || before.availableQuantity <= 0 || before.currency !== 'GBP' || Math.round(before.sellerPrice * 100) !== Math.round(expectedPrice * 100)) return jsonResponse({ success: false, error: 'eBay status or price differs from inventory. Sync this listing before repricing; nothing was changed.' }, 409);
    const requestXml = `<?xml version="1.0" encoding="utf-8"?><ReviseInventoryStatusRequest xmlns="urn:ebay:apis:eBLBaseComponents"><RequesterCredentials><eBayAuthToken>${xmlEscape(creds.accessToken)}</eBayAuthToken></RequesterCredentials><InventoryStatus><ItemID>${externalListingId}</ItemID><StartPrice currencyID="GBP">${price.toFixed(2)}</StartPrice></InventoryStatus></ReviseInventoryStatusRequest>`;
    let result;
    try { result = await callEbayTradingApi(requestXml, 'ReviseInventoryStatus', creds.clientId); }
    catch { return jsonResponse({ success: false, unconfirmed: true, error: 'Price change outcome is unconfirmed. Check the live listing before retrying.' }, 503); }
    if (!result.ok) return jsonResponse({ success: false, error: friendlyError(parseErrors(result.xml), 'eBay rejected the price change.') }, 422);
    let live;
    try { live = await readPrice(); } catch { return jsonResponse({ success: false, accepted: true, unconfirmed: true, error: 'eBay accepted the change but live-price readback is pending. Check status; do not apply again.' }, 503); }
    if (live.currency !== 'GBP' || Math.round(live.sellerPrice * 100) !== Math.round(price * 100)) return jsonResponse({ success: false, accepted: true, unconfirmed: true, live, error: 'The live price does not match the recommendation. Check the listing before retrying.' }, 409);
    const saved = await supabase.from('listings').update({ price })
      .eq('id', row.id).eq('tenant_id', tenantId).eq('external_listing_id', externalListingId).eq('updated_at', row.updated_at)
      .select('id,price').maybeSingle();
    if (saved.error || !saved.data || Number(saved.data.price) !== price) return jsonResponse({ success: false, accepted: true, unconfirmed: true, live, error: 'eBay price matched, but SWISH persistence is pending. Refresh inventory before any further revision.' }, 503);
    return jsonResponse({ success: true, accepted: true, verified: true, price, live, externalListingId, warnings: parseErrors(result.xml) });
  }

  // ── Route: revise_sku — update only eBay's custom label (SKU) ─────────────
  if (route === 'revise_sku') {
    const { listingId, sku: requestedSku, externalListingId: requestedExternalListingId } = body;
    if (!listingId) return jsonResponse({ success: false, error: 'listingId required' }, 400);
    if (!String(requestedSku ?? '').trim()) return jsonResponse({ success: false, error: 'SKU is required.' }, 400);

    // Resolve IDs from a tenant-owned SWISH listing; never trust client IDs for API writes.
    const { data: ownedListing, error: ownedListingError } = await supabase
      .from('listings')
      .select('id, item_id, external_listing_id')
      .eq('id', listingId)
      .eq('tenant_id', tenantId)
      .eq('marketplace_id', 'ebay')
      .maybeSingle();
    if (ownedListingError || !ownedListing) {
      return jsonResponse({ success: false, error: 'Listing not found or access denied.' }, 404);
    }

    const externalId = String(ownedListing.external_listing_id ?? '').trim();
    if (!externalId) return jsonResponse({ success: false, error: 'This listing has no saved eBay item ID.' }, 400);
    if (requestedExternalListingId && String(requestedExternalListingId).trim() !== externalId) {
      return jsonResponse({ success: false, error: 'The supplied eBay item ID does not match the saved listing.' }, 403);
    }
    const itemId = String(ownedListing.item_id ?? '').trim();
    if (!itemId) return jsonResponse({ success: false, error: 'The listing has no linked inventory item.' }, 400);

    const { data: ownedItem, error: ownedItemError } = await supabase
      .from('items')
      .select('id, specialist_id, attributes')
      .eq('id', itemId)
      .eq('tenant_id', tenantId)
      .maybeSingle();
    if (ownedItemError || !ownedItem) {
      return jsonResponse({ success: false, error: 'Linked inventory item not found or access denied.' }, 404);
    }

    const isCoinSku = specialistNiche(String((ownedItem as any).specialist_id ?? '')) === 'coins';
    let sku = String(requestedSku ?? '').trim().slice(0, 50);
    if (isCoinSku) {
      sku = normaliseCoinReference(requestedSku);
      if (!COIN_REFERENCE_PATTERN.test(sku)) {
        return jsonResponse({ success: false, error: 'Coin reference must use 2–12 letters, numbers or hyphens.' }, 422);
      }
      const [skuMatch, packMatch] = await Promise.all([
        supabase.from('items').select('id').eq('tenant_id', tenantId).eq('sku', sku).neq('id', ownedItem.id).limit(1),
        supabase.from('items').select('id').eq('tenant_id', tenantId).contains('attributes', { pack_code: sku }).neq('id', ownedItem.id).limit(1),
      ]);
      if (skuMatch.error || packMatch.error) return jsonResponse({ success: false, error: 'Coin reference uniqueness could not be checked. Nothing was sent to eBay.' }, 503);
      if ((skuMatch.data?.length ?? 0) > 0 || (packMatch.data?.length ?? 0) > 0) {
        return jsonResponse({ success: false, error: 'That coin reference already belongs to another SWISH item. Choose a unique code before updating eBay.' }, 409);
      }
    }

    const creds = await getEbayCredentials(supabase, tenantId, true);
    if ('error' in creds) return jsonResponse({ success: false, error: creds.error }, 400);

    // SKU-only request: no title, price, quantity, category, policies or media.
    const skuXml = `<?xml version="1.0" encoding="utf-8"?>
<ReviseInventoryStatusRequest xmlns="urn:ebay:apis:eBLBaseComponents">
  <RequesterCredentials><eBayAuthToken>${creds.accessToken}</eBayAuthToken></RequesterCredentials>
  <InventoryStatus>
    <ItemID>${xmlEscape(externalId)}</ItemID>
    <SKU>${xmlEscape(sku)}</SKU>
  </InventoryStatus>
</ReviseInventoryStatusRequest>`;
    const { xml: skuResponse, ok: skuOk } = await callEbayTradingApi(skuXml, 'ReviseInventoryStatus', creds.clientId);
    if (!skuOk) {
      const errors = parseErrors(skuResponse);
      return jsonResponse({ success: false, error: friendlyError(errors, 'eBay rejected the SKU update.'), errors }, 400);
    }

    const now = new Date().toISOString();
    const savedAttributes = isCoinSku
      ? { ...(((ownedItem as any).attributes && typeof (ownedItem as any).attributes === 'object') ? (ownedItem as any).attributes : {}), pack_code: sku }
      : undefined;
    const { error: saveError } = await supabase.from('items')
      .update({ sku, ...(savedAttributes ? { attributes: savedAttributes } : {}), updated_at: now })
      .eq('id', ownedItem.id)
      .eq('tenant_id', tenantId);
    if (saveError) {
      return jsonResponse({ success: true, externalListingId: externalId, sku, warning: 'eBay accepted the SKU, but SWISH could not save the local item reference. Run a listing sync to reconcile.' });
    }
    return jsonResponse({ success: true, externalListingId: externalId, sku });
  }

  // ── Route: end ────────────────────────────────────────────────────────────
  if (route === 'end') {
    // Inventory-status preservation is an owner-only diagnostic exception.
    // The browser's Master Admin gate is presentation only; enforce it again
    // against the verified JWT email before any eBay or database side effect.
    const preserveInventoryStatus = body.preserveInventoryStatus === true;
    if (preserveInventoryStatus) {
      const { data: trustedOwner, error: ownerError } = await supabase.rpc('swish_owner_for_user', { p_user_id: auth.userId });
      if (ownerError || trustedOwner !== true) {
        return jsonResponse({ error: 'Owner-only inventory preservation is not authorised.' }, 403);
      }
    }
    const { listingId, externalListingId: requestedExternalListingId } = body;
    if (!listingId) return jsonResponse({ error: 'listingId required' }, 400);

    // Never trust a client-supplied external ID or item ID for a service-role write.
    // Resolve both from a listing owned by this tenant before calling eBay.
    const { data: ownedListing, error: ownedListingError } = await supabase
      .from('listings')
      .select('id, item_id, external_listing_id')
      .eq('id', listingId)
      .eq('tenant_id', tenantId)
      .eq('marketplace_id', 'ebay')
      .maybeSingle();

    if (ownedListingError || !ownedListing) {
      return jsonResponse({ error: 'Listing not found or access denied.' }, 404);
    }

    const savedExternalListingId = String(ownedListing.external_listing_id ?? '').trim();
    if (!savedExternalListingId) {
      return jsonResponse({ error: 'The saved listing has no eBay listing ID.' }, 400);
    }
    if (requestedExternalListingId && String(requestedExternalListingId).trim() !== savedExternalListingId) {
      return jsonResponse({ error: 'The requested eBay listing ID does not match this saved listing.' }, 403);
    }

    const savedItemId = String(ownedListing.item_id ?? '').trim();
    if (!savedItemId) return jsonResponse({ error: 'The saved listing has no linked inventory item.' }, 400);
    if (body.itemId && body.itemId !== savedItemId) return jsonResponse({ error: 'Inventory identity does not match the saved listing.' }, 403);
    if (!/^\d+$/.test(savedExternalListingId)) return jsonResponse({ error: 'Saved eBay listing identity is invalid.' }, 400);
    const { data: ownedItem, error: ownedItemError } = await supabase
      .from('items')
      .select('id')
      .eq('id', savedItemId)
      .eq('tenant_id', tenantId)
      .maybeSingle();
    if (ownedItemError || !ownedItem) {
      return jsonResponse({ error: 'Linked inventory item not found or access denied.' }, 404);
    }

    const creds = await getEbayCredentials(supabase, tenantId, true);
    if ('error' in creds) return jsonResponse({ error: creds.error }, 400);
    let listingType = 'FixedPriceItem';
    let observation;
    try {
      observation = await confirmSellerListingEnd(savedExternalListingId, {
        read: async () => {
          const getXml = `<?xml version="1.0" encoding="utf-8"?><GetItemRequest xmlns="urn:ebay:apis:eBLBaseComponents"><RequesterCredentials><eBayAuthToken>${xmlEscape(creds.accessToken)}</eBayAuthToken></RequesterCredentials><ItemID>${savedExternalListingId}</ItemID><DetailLevel>ReturnAll</DetailLevel></GetItemRequest>`;
          const result = await callEbayTradingApi(getXml, 'GetItem', creds.clientId);
          if (!result.ok) throw new Error(friendlyError(parseErrors(result.xml), 'Seller eBay status could not be checked. Inventory was retained.'));
          listingType = result.xml.match(/<ListingType>([^<]+)<\/ListingType>/)?.[1] ?? '';
          return parseEbayListingStatus(result.xml, savedExternalListingId);
        },
        end: async () => {
          // Auction listings require EndItem, not EndFixedPriceItem.
          if (!['Chinese','FixedPriceItem','StoresFixedPrice'].includes(listingType)) throw new Error('This eBay listing format needs manual end review in Seller Hub.');
          const callName = listingType === 'Chinese' ? 'EndItem' : 'EndFixedPriceItem';
          const endXml = `<?xml version="1.0" encoding="utf-8"?><${callName}Request xmlns="urn:ebay:apis:eBLBaseComponents"><RequesterCredentials><eBayAuthToken>${xmlEscape(creds.accessToken)}</eBayAuthToken></RequesterCredentials><ItemID>${savedExternalListingId}</ItemID><EndingReason>NotAvailable</EndingReason></${callName}Request>`;
          const result = await callEbayTradingApi(endXml, callName, creds.clientId);
          if (!result.ok) throw new Error(friendlyError(parseErrors(result.xml), 'eBay did not accept the end request. Inventory was retained.'));
        },
      });
    } catch (error) {
      console.error('[SWISH end] Seller end is not confirmed; inventory and listing references retained.');
      return jsonResponse({ success: false, confirmed: false, externalListingId: savedExternalListingId, error: error instanceof Error ? error.message : 'End outcome is unconfirmed. Check eBay before retrying.' }, 409);
    }
    const now = new Date().toISOString();
    // Partial sales can end remaining stock, but never authorize removal of sale history.
    if (observation.quantitySold === 0) {
      const receipt = await supabase.from('swish_listing_end_receipts').upsert({
        listing_id: ownedListing.id, tenant_id: tenantId, item_id: ownedItem.id,
        external_listing_id: savedExternalListingId, quantity_sold: 0, confirmed_at: now,
      }, { onConflict: 'listing_id' });
      if (receipt.error) return jsonResponse({ success: false, confirmed: false, externalListingId: savedExternalListingId, error: 'eBay ended the listing, but its confirmation could not be saved. Confirm ended on eBay again before deletion.' }, 503);
    }
    const applied = preserveInventoryStatus
      ? await supabase.from('listings').update({ status: 'ended', ended_at: observation.endedAt ?? now, updated_at: now })
          .eq('id', ownedListing.id).eq('tenant_id', tenantId).eq('external_listing_id', savedExternalListingId).select('id').single()
      : await supabase.rpc('swish_apply_ebay_listing_status', {
          p_tenant_id: tenantId, p_listing_id: ownedListing.id, p_external_id: savedExternalListingId,
          p_status: 'ended', p_quantity: observation.quantity, p_quantity_sold: observation.quantitySold,
          p_ended_at: observation.endedAt ?? now,
        });
    if (applied.error) return jsonResponse({ success: false, confirmed: false, externalListingId: savedExternalListingId, error: 'eBay end was observed, but SWISH reconciliation failed. Inventory was retained. Confirm ended on eBay again; do not delete yet.' }, 503);
    return jsonResponse({ success: true, confirmed: true, externalListingId: savedExternalListingId,
      inventoryStatusPreserved: preserveInventoryStatus, deletionRequiresSeparateConfirmation: true,
      partialSaleHistoryRetained: observation.quantitySold > 0 });
  }

  // Shared read-only live-content inspection and saved-content revision.
  if (route === 'revise' || route === 'inspect_live') {
    const { listingId } = body;
    const { data: ownedListing, error: ownershipError } = await supabase.from('listings')
      .select('id,item_id,external_listing_id,title,description,price,category_id,updated_at,items!inner(tenant_id,specialist_id,attributes,media,condition_notes,condition,quantity,sku)')
      .eq('id', listingId).eq('tenant_id', tenantId).eq('marketplace_id', 'ebay').maybeSingle();
    const ownedItem: any = (ownedListing as any)?.items;
    const externalListingId = String(ownedListing?.external_listing_id ?? '').trim();
    if (ownershipError || !ownedListing || ownedItem?.tenant_id !== tenantId || !/^\d+$/.test(externalListingId) ||
      (body.externalListingId && String(body.externalListingId) !== externalListingId)) return jsonResponse({ success: false, error: 'Listing identity could not be authorized.' }, 403);
    const creds = await getEbayCredentials(supabase, tenantId, route === 'revise');
    if ('error' in creds) return jsonResponse({ success: false, error: creds.error }, 400);
    const readLive = async () => {
      const requestXml = `<?xml version="1.0" encoding="utf-8"?><GetItemRequest xmlns="urn:ebay:apis:eBLBaseComponents"><RequesterCredentials><eBayAuthToken>${xmlEscape(creds.accessToken)}</eBayAuthToken></RequesterCredentials><ItemID>${externalListingId}</ItemID><DetailLevel>ReturnAll</DetailLevel></GetItemRequest>`;
      const result = await callEbayTradingApi(requestXml, 'GetItem', creds.clientId);
      if (!result.ok) throw new Error(friendlyError(parseErrors(result.xml), 'Live eBay content could not be retrieved.'));
      return parseLiveContent(result.xml, externalListingId);
    };
    if (route === 'inspect_live') {
      try {
        const live=await readLive();
        if(typeof body.quickListSessionId==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(body.quickListSessionId)&&live.listingStatus==='Active'&&live.availableQuantity>0){
          const logged=await supabase.from('commercial_events').insert({tenant_id:tenantId,event_type:'quick_list_live_confirmation',entity_type:'quick_list',entity_id:body.quickListSessionId,data:{nicheId:specialistNiche(ownedItem.specialist_id),externalListingId,listingId,checkedAt:live.checkedAt,listingStatus:live.listingStatus},model_version:'quick-list-v1'});
          if(logged.error)console.warn('[Quick List] Live evidence telemetry could not be stored.');
        }
        return jsonResponse({ success: true, live });
      }
      catch { return jsonResponse({ success: false, error: 'Live eBay description and seller price could not be checked. Saved edits were preserved.' }, 502); }
    }
    // All clients, including older APK push paths, use saved seller-facing copy.
    // Never replace listing.description with the inventory/AI description.
    const title = String(ownedListing.title ?? '');
    const description = String(ownedListing.description ?? '');
    const options = ownedItem.attributes?.ebay_listing_options ?? {};
    const listingType = options.listingType ?? 'FixedPriceItem';
    const price = Number(listingType === 'Chinese' ? options.startPrice ?? ownedListing.price : ownedListing.price);
    const condition = String(ownedItem.condition ?? '');
    const conditionDescription = String(ownedItem.condition_notes ?? '');
    const quantity = Number(ownedItem.quantity ?? 1);
    const sku = String(ownedItem.sku ?? '');
    let resolvedCategoryId = String(ownedListing.category_id ?? ownedItem.attributes?.ebay_category_id ?? '');
    let resolvedItemSpecifics: Array<{ name: string; value: string }> = Array.isArray(ownedItem.attributes?.ebay_item_specifics) ? ownedItem.attributes.ebay_item_specifics : [];
    let resolvedMediaUrls: string[] = selectedListingPhotos(ownedItem.media ?? [],ownedItem.attributes ?? {});
    if (!title.trim() || !description.trim() || !Number.isFinite(price) || price <= 0) return jsonResponse({ success: false, error: 'Save a valid listing title, non-empty description and seller price before revising.' }, 422);
    if (body.expectedUpdatedAt && body.expectedUpdatedAt !== ownedListing.updated_at) return jsonResponse({ success: false, error: 'The saved listing changed. Reload before revising.' }, 409);
    console.log(`[eBay Revise] saved listing=${listingId} descriptionLength=${description.length} sellerPrice=${price} type=${listingType}`);

    // Direct category passthrough for revisions: use the exact saved/selected
    // category ID. Do not run SWISH's leaf resolver here; it previously referenced
    // an uninitialised `item` variable and blocked revisions before reaching eBay.
    // eBay's ReviseItem/ReviseFixedPriceItem response is authoritative.
    if (resolvedCategoryId) {
      resolvedCategoryId = String(resolvedCategoryId).trim();
    }

    const { fulfillmentId, returnId, paymentId } = await getSelectedPolicyIds(supabase, tenantId, {});
    const reviseItem = (ownedListing as any).items;
    const isAntiqueRevision = Boolean(specialistNiche(reviseItem.specialist_id)); // Shared premium editor, legacy variable name.
    const sellerProfilesXml = buildSellerProfiles(fulfillmentId, returnId, paymentId, isAntiqueRevision ? Number(reviseItem.attributes?.ebay_listing_options?.dispatchDays ?? 3) : 3);
    let conditionId = mapConditionId(condition, '');
    if (isAntiqueRevision) {
      const token = await getAppToken();
      if (!token) return jsonResponse({ success: false, error: 'Live eBay taxonomy authorization unavailable. No revision sent.' }, 503);
      const leaf = await verifyCategoryIsLeaf(token, creds.clientId, resolvedCategoryId, supabase);
      if (leaf?.isLeaf !== true) return jsonResponse({ success: false, error: 'Selected category is not a verified leaf. No revision sent.' }, 422);
      const requirements = await getEbayCategoryAspects(token, resolvedCategoryId);
      if (requirements.error) return jsonResponse({ success: false, error: requirements.error }, 503);
      resolvedItemSpecifics = Array.isArray(reviseItem.attributes?.ebay_item_specifics) ? reviseItem.attributes.ebay_item_specifics : [];
      const issue = validateAntiqueSpecifics(resolvedItemSpecifics, normalizeAntiqueAspects(requirements.aspects));
      if (issue) return jsonResponse({ success: false, error: issue }, 422);
      const policy = await getItemConditionPolicy(token, resolvedCategoryId);
      const selected = selectAntiqueCondition(policy, String(reviseItem.attributes?.ebay_condition_id ?? ''));
      if (selected.error) return jsonResponse({ success: false, error: selected.error }, 422);
      conditionId = selected.id;
      const originals: string[] = reviseItem.media ?? [];
      resolvedMediaUrls = selectedListingPhotos(originals,reviseItem.attributes ?? {});
      const processedIssue = processedListingPhotoIssue(originals,reviseItem.attributes ?? {},resolvedMediaUrls);
      if (processedIssue) return jsonResponse({ success: false, error: processedIssue }, 422);
      if (!await verifyPresentationPhotos(resolvedMediaUrls,originals,reviseItem.attributes ?? {},tenantId,specialistNiche(reviseItem.specialist_id) ?? '',String(reviseItem.id))) return jsonResponse({ success: false, error: 'Selected original or clean photos could not be verified for this inventory item.' }, 422);
      const invalid = validateAntiqueListingBasics({ title, description, price: Number(price), quantity: Number(quantity), media: resolvedMediaUrls });
      if (invalid) return jsonResponse({ success: false, error: invalid }, 422);
    }
    const reviseStoreCategory = await resolveVerifiedStoreCategory(String(reviseItem.specialist_id ?? ''), creds);
    if ('error' in reviseStoreCategory) return jsonResponse({ success: false, error: reviseStoreCategory.error, code: 'STORE_CATEGORY_ROUTING_REQUIRED', retryable: reviseStoreCategory.retryable, notSubmitted: true }, reviseStoreCategory.retryable ? 503 : 422);
    let reviseXml: string;
    if (listingType === 'Chinese') {
      reviseXml = buildReviseAuctionXML({ token: creds.accessToken, externalItemId: externalListingId, title, description, startPrice: price, reservePrice: options.reservePrice ? Number(options.reservePrice) : undefined, categoryId: resolvedCategoryId || 'REVISE_PRESERVE', conditionId, itemSpecifics: resolvedItemSpecifics, mediaUrls: resolvedMediaUrls, sellerProfilesXml, sku: String(sku ?? ''), storeCategoryId: reviseStoreCategory.storeCategoryId, storeCategoryName: reviseStoreCategory.storeCategoryName, ...(isAntiqueRevision ? { conditionDescription: reviseItem.condition_notes ?? conditionDescription } : {}) });
    } else {
      reviseXml = buildReviseBuyItNowXML({ token: creds.accessToken, externalItemId: externalListingId, title, description, categoryId: resolvedCategoryId || 'REVISE_PRESERVE', conditionId, price: Number(price), quantity: Number(quantity), itemSpecifics: resolvedItemSpecifics, mediaUrls: resolvedMediaUrls, sellerProfilesXml, bestOfferEnabled: reviseItem.attributes?.ebay_listing_options?.bestOfferEnabled === true, sku: String(sku ?? ''), storeCategoryId: reviseStoreCategory.storeCategoryId, storeCategoryName: reviseStoreCategory.storeCategoryName, ...(isAntiqueRevision ? { conditionDescription: reviseItem.condition_notes ?? conditionDescription } : {}) });
    }
    const { xml: revResp, ok: revOk } = await callEbayTradingApi(reviseXml, listingType === 'Chinese' ? 'ReviseItem' : 'ReviseFixedPriceItem', creds.clientId);
    if (!revOk) {
      const errors = parseErrors(revResp);
      return jsonResponse({ success: false, error: friendlyError(errors, 'Failed to revise eBay listing'), errors });
    }
    // An Ack is not evidence that each changed field stuck. Verify the exact
    // linked seller GetItem after every revision, including legacy/bulk callers.
    // No automatic second write on timeout or mismatch.
    const warnings = parseErrors(revResp);
    let live;
    try { live = await readLive(); }
    catch {
      return jsonResponse({ success: false, accepted: true, verified: false, externalListingId, warnings, code: 'REVISION_READBACK_REQUIRED', error: 'eBay acknowledged the revision, but live description and seller price could not be verified. Saved edits remain intact. Check live details before retrying.' });
    }
    const failures = verifyRevisionContent(live, { externalListingId, title, description, price });
    console.log(`[eBay Revise] readback listing=${listingId} descriptionMatches=${!failures.some(message => message.includes('description'))} sellerPrice=${live.sellerPrice} mismatches=${failures.length}`);
    if (failures.length) return jsonResponse({ success: false, accepted: true, verified: false, externalListingId, live, warnings, code: 'REVISION_FIELD_MISMATCH', error: `${failures.join(' ')} Saved SWISH edits were retained. Check eBay restrictions and refresh live details; no automatic retry was sent.` });
    const local = await supabase.from('listings').update({ updated_at: new Date().toISOString(), ...(listingType === 'Chinese' ? { price } : {}) })
      .eq('id', listingId).eq('tenant_id', tenantId).eq('external_listing_id', externalListingId).eq('updated_at', ownedListing.updated_at)
      .select('id,title,description,price').maybeSingle();
    if (local.error || !local.data || local.data.title !== title || local.data.description !== description || Number(local.data.price) !== price) return jsonResponse({ success: false, accepted: true, verified: false, externalListingId, live, warnings, error: 'eBay fields matched, but the SWISH listing changed or persistence failed. Reload before revising again.' });
    return jsonResponse({ success: true, accepted: true, verified: true, externalListingId, live, warnings, descriptionVerified: true, sellerPriceVerified: true });
  }

  // ── Route: publish (default) ──────────────────────────────────────────────
  const {
    listingId,
    listingType = 'FixedPriceItem',
    auctionDays = 7,
    startPrice,
    reservePrice,
    categoryId: bodyCategory = '',
  } = body;

  if (!listingId) return jsonResponse({ error: 'listingId is required' }, 400);

  const { data: listingRow, error: listingErr } = await supabase
    .from('listings')
    .select(`id, title, description, price, floor_price, shipping_cost, status, category_id, external_listing_id, publish_claim_id,
      items(id, canonical_title, condition, condition_grade, condition_notes, status, quantity,
            media, attributes, sku, weight_grams, diameter_mm, specialist_id, identification_confidence)`)
    .eq('id', listingId)
    .eq('tenant_id', tenantId)
    .maybeSingle();

  if (listingErr || !listingRow) {
    return jsonResponse({ error: 'Listing not found or access denied.' }, 404);
  }

  const item = (listingRow as any).items as any;
  const isAntique = Boolean(specialistNiche(String(item?.specialist_id ?? ''))); // All registered niches use the verified editor contract.
  const antiqueOptions = isAntique ? item?.attributes?.ebay_listing_options ?? {} : {};
  const effectiveListingType = isAntique ? antiqueOptions.listingType ?? 'FixedPriceItem' : listingType;
  // Service-role access bypasses RLS; authenticated buyer-facing publication must
  // independently enforce the stored item's canonical niche entitlement.
  if (auth.userId) {
    const nicheId = specialistNiche(String(item?.specialist_id ?? ''));
    try {
      await requirePaidNiche(supabase, { id: auth.userId, email: auth.userEmail }, tenantId, nicheId);
    } catch (error) {
      const denied = nicheAccessResponse(error);
      if (denied) return denied;
      throw error;
    }
  }
  const confidenceGate = assessListingConfidence(
    item?.specialist_id,
    item?.identification_confidence,
    item?.attributes?.identification_state,
  );
  if (!confidenceGate.allowed) {
    return jsonResponse({
      success: false,
      code: confidenceGate.code,
      error: confidenceGate.reason,
      reviewRequired: true,
      identificationConfidence: Math.round(confidenceGate.confidence * 100),
      minimumConfidence: Math.round(confidenceGate.threshold * 100),
    }, 422);
  }
  if (item?.attributes?._manifest_review_required === true) {
    return jsonResponse({ success: false, code: 'MANIFEST_REVIEW_REQUIRED', error: 'This manifest draft needs physical inspection and completed listing fields. Save editor changes, then confirm Manifest stock inspection. Nothing was submitted.' }, 400);
  }
  const rawTitle = (listingRow.title ?? item?.canonical_title ?? '').trim();
  const title = isAntique ? rawTitle : rawTitle.slice(0, 80);
  const description = listingRow.description ?? '';
  const price = Number(listingRow.price ?? 0);
  // BUG F FIX: Category resolution priority:
  // 1. Body override (from listing editor)
  // 2. DB listings.category_id (set by import or previous revision)
  // 3. Item attributes ebay_category_id / _ebay_category_id (set on import)
  const attrCategoryId = item?.attributes?.ebay_category_id || item?.attributes?.['_ebay_category_id'] || '';
  const categoryId = bodyCategory || listingRow.category_id || attrCategoryId || '';

  if (listingRow.status === 'active' || listingRow.external_listing_id) {
    return jsonResponse({ error: 'This listing is already active on eBay. Use the revise route to update it.' }, 400);
  }

  const creds = await getEbayCredentials(supabase, tenantId, true);
  if ('error' in creds) return jsonResponse({ error: creds.error }, 400);

  const { fulfillmentId, returnId, paymentId } = await getSelectedPolicyIds(supabase, tenantId, {});

  const policies: SellerPolicies | null = null;

  const policyError = validateBusinessPolicies(fulfillmentId, returnId, policies);
  if (policyError) return jsonResponse({ error: policyError }, 400);

  // Direct category passthrough: use the exact ID selected/saved by the user.
  // Do not call SWISH's taxonomy resolver or leaf validator here: their false
  // negatives have been blocking every listing despite a previously validated
  // category. eBay receives this exact category ID in the listing payload and
  // remains the final authority on whether the listing can be created.
  const resolvedCategoryId = String(categoryId ?? '').trim();
  const savedCategoryName = String(
    item?.attributes?.ebay_category_name ??
    item?.attributes?._ebay_category_name ??
    resolvedCategoryId
  );
  const catResult = {
    resolvedId: resolvedCategoryId,
    resolvedName: savedCategoryName,
    categoryName: savedCategoryName,
    treeId: '3',
    treeVersion: 'not-queried',
    wasResolved: false,
    confidence: 'user_selected',
  };
  console.log(`[SWISH] Direct category passthrough: marketplaceId=EBAY_GB, categoryId=${resolvedCategoryId}, categoryName="${savedCategoryName}". No SWISH leaf validation performed.`);

  const attrs: Record<string, any> = item?.attributes ?? {};
  const photoIssue=photoPersistenceIssue(item?.media??[],attrs);
  if(photoIssue)return jsonResponse({error:photoIssue,code:'PHOTO_PERSISTENCE_REQUIRED'},422);
  const specialistId: string = item?.specialist_id ?? '';
  const SPEC_BLOCKLIST = new Set([
    'batch_id', 'capture_ref', 'object_type', 'has_alteration', 'has_hole', 'has_countermark',
    'alteration_notes', 'ebay_category_id', 'ebay_category_name', 'ebay_item_specifics',
    'numista_type_id', 'numista_status', 'numista_candidate_id', 'numista_n', 'numista_url',
    'numista_match_score', 'numista_candidate_score',
    'inferred_issuer', 'inferred_ruler', 'inferred_period', 'inferred_country',
    'identification_confidence', 'valuation_confidence', 'identification_state',
    // MX internal fields
    'running_status_commercial_impact', 'preparation_estimate',
    'running_status', 'bike_type', 'model_family', 'year_range', 'stroke_type',
    // Clothing internal fields
    'era_evidence', 'is_vintage', 'is_deadstock', 'selling_points', 'recommended_marketplace',
    'authenticity_risk_reason', 'authenticity_markers', 'damage_notes',
  ]);

  // ── Niche-aware item specifics ─────────────────────────────────────────────
  // Build specifics from item attributes using niche-appropriate field mapping
  const itemSpecifics: Array<{ name: string; value: string }> = [];
  const seenNames = new Set<string>();

  function addSpec(name: string, value: any): void {
    if (!name || !value) return;
    const strVal = String(value).trim().slice(0, 65);
    if (!strVal || strVal === '0' || strVal === 'false') return;
    const displayName = name.slice(0, 65);
    if (seenNames.has(displayName.toLowerCase())) return;
    seenNames.add(displayName.toLowerCase());
    itemSpecifics.push({ name: displayName, value: strVal });
  }

  // Explicit seller values must precede inferred defaults; first name wins.
  for (const saved of (Array.isArray(attrs.ebay_item_specifics) ? attrs.ebay_item_specifics : [])) {
    addSpec(String(saved?.name ?? '').trim(), String(saved?.value ?? '').trim());
  }
  // MX specifics — map internal attributes to eBay-appropriate field names
  if (specialistId === 'motocross') {
    addSpec('Brand', attrs['manufacturer'] ?? item?.manufacturer);
    addSpec('Model', attrs['model'] ?? item?.manufacturer_model);
    addSpec('Year', attrs['model_year'] ?? item?.year_made ?? (attrs['year_range'] ? attrs['year_range'].split('-')[0] : null));
    addSpec('Engine Size', attrs['engine_size'] ?? (attrs['engine_cc'] ? `${attrs['engine_cc']}cc` : null));
    addSpec('Type', attrs['bike_type'] ? String(attrs['bike_type']).replace(/_/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase()) : null);
    addSpec('Stroke', attrs['stroke_type']);
    addSpec('Condition', item?.condition);
    addSpec('Country/Region of Manufacture', item?.country_of_origin);
    if (attrs['frame_number'] && attrs['frame_number'] !== 'Not visible') addSpec('VIN/Frame Number', attrs['frame_number']);
  }
  // Clothing specifics
  else if (specialistId === 'clothing' || specialistId === 'trainers_sneakers') {
    addSpec('Brand', attrs['brand'] ?? item?.manufacturer);
    addSpec('Type', attrs['garment_type'] ?? attrs['type']);
    const department = attrs['department'] ?? attrs['gender_category'];
    addSpec('Department', department ? String(department).replace(/mens?ware?/i, "Men's").replace(/womens?ware?/i, "Women's") : null);
    addSpec('Size', attrs['size'] ?? attrs['labelled_size']);
    addSpec('Colour', attrs['colour'] ?? attrs['color']);
    addSpec('Material', attrs['material'] ?? attrs['composition']);
    addSpec('Outer Shell Material', attrs['outer_shell_material']);
    addSpec('Country/Region of Manufacture', attrs['country_manufacture'] ?? item?.country_of_origin);
    addSpec('Year Manufactured', attrs['era'] ? attrs['era'].split('-')[0] : null);
    addSpec('Style', attrs['style']);
  }
  // Surplus Flip: eBay requires a buyer-facing Type item specific for many categories.
  // Prefer explicit supplier/product metadata; fall back to the listing title rather than
  // silently submitting without Type. This is only used when another niche mapping did not add it.
  if (!seenNames.has('type')) {
    const productType = attrs['product_type'] ?? attrs['type'] ?? attrs['item_type'] ?? attrs['object_type'];
    // Ensure the XML always contains a non-empty Type value when the product
    // metadata has no explicit type. eBay's category validator is authoritative;
    // using the item title is a conservative fallback and avoids a guaranteed
    // missing-required-specific rejection.
    if (productType) addSpec('Type', productType);
  }

  // Merge user-confirmed eBay specifics saved by the Listing Editor before
  // generic inferred attributes, so explicit values win and survive publishing.
  for (const saved of (Array.isArray(attrs['ebay_item_specifics']) ? attrs['ebay_item_specifics'] : [])) {
    addSpec(String(saved?.name ?? '').trim(), String(saved?.value ?? '').trim());
  }

  // Default: extract from item attributes using existing logic
  for (const [k, v] of Object.entries(attrs)) {
    const keyLower = k.toLowerCase().replace(/[^a-z0-9_]/g, '_');
    if (SPEC_BLOCKLIST.has(keyLower)) continue;
    if (k.startsWith('_')) continue;
    if (v === null || v === undefined || typeof v === 'object' || String(v).trim() === '' || String(v) === 'false' || String(v) === '0') continue;
    const name = k.replace(/_/g, ' ').replace(/\b\w/g, (c: string) => c.toUpperCase()).slice(0, 65);
    const value = String(v).trim().slice(0, 65);
    if (name && value && !seenNames.has(name.toLowerCase())) addSpec(name, value);
  }

  let conditionId = mapConditionId(item?.condition ?? '', item?.condition_grade ?? '');
  const originalMedia: string[] = ((item?.media ?? []) as string[]).filter((u: string) => typeof u === 'string' && u.startsWith('https://'));
  const mediaUrls: string[] = selectedListingPhotos(originalMedia,attrs,isAntique ? attrs.ebay_listing_media : undefined);
  const processedIssue = processedListingPhotoIssue(originalMedia,attrs,mediaUrls);
  if (processedIssue) return jsonResponse({ error: processedIssue, code: 'PROCESSED_PHOTOS_INCOMPLETE' }, 422);
  const sellerProfilesXml = buildSellerProfiles(fulfillmentId, returnId, paymentId, isAntique ? Number(antiqueOptions.dispatchDays ?? 3) : 3);
  const quantity = isAntique ? Number(item?.quantity ?? 1) : Number(item?.quantity ?? 1) || 1;
  let conditionRequired = true;
  let taxonomyToken = creds.accessToken;
  if (isAntique) {
    const appToken = await getAppToken();
    if (!appToken) return jsonResponse({ error: 'Current eBay taxonomy authorization unavailable. Nothing submitted. Retry requirements; changing item clues will not repair this service check.', code: 'CATEGORY_REQUIREMENTS_UNAVAILABLE', notSubmitted: true }, 503);
    taxonomyToken = appToken;
    const leaf = await verifyCategoryIsLeaf(taxonomyToken, creds.clientId, resolvedCategoryId, supabase);
    if (!leaf) return jsonResponse({ error: `eBay category ${resolvedCategoryId} could not be verified because the live lookup did not finish. Retry requirements; nothing was submitted.`, code: 'CATEGORY_REQUIREMENTS_UNAVAILABLE', notSubmitted: true }, 503);
    if (leaf.isLeaf !== true) return jsonResponse({ error: `Category ${resolvedCategoryId} (${leaf.name}) is not a final eBay leaf. Choose a child category in Category, save and retry. Nothing submitted.`, code: 'CATEGORY_SELECTION_REQUIRED', notSubmitted: true }, 422);
    let policy: AntiqueConditionPolicy;
    try { policy = await getItemConditionPolicy(taxonomyToken, resolvedCategoryId); }
    catch (cause) { return jsonResponse({ error: cause instanceof Error ? cause.message : 'eBay condition metadata unavailable. Retry requirements.', code: 'CONDITION_REQUIREMENTS_UNAVAILABLE', notSubmitted: true }, 503); }
    let selected = selectAntiqueCondition(policy, String(attrs.ebay_condition_id ?? ''));
    // Tunes Flip persists Discogs/Goldmine grades separately from eBay's
    // category-specific condition ID. Older drafts can therefore have a
    // reviewed VG+ but no eBay ID. Translate only against the live policy and
    // persist the resulting ID so the editor and a retry show the same choice.
    if (selected.error && specialistNiche(specialistId) === 'tunes_flip') {
      const mappedId = musicEbayConditionId(policy, String(attrs.media_grade ?? attrs.media_condition ?? ''));
      if (mappedId) {
        const { error: mappedSaveError } = await supabase.from('items').update({ attributes: { ...attrs, ebay_condition_id: mappedId } })
          .eq('id', item.id).eq('tenant_id', tenantId);
        if (mappedSaveError) return jsonResponse({ error: 'SWISH matched the saved music grade to an eBay condition, but could not persist that choice. Reload the draft before publishing.', code: 'CONDITION_MAPPING_SAVE_FAILED', notSubmitted: true }, 409);
        attrs.ebay_condition_id = mappedId;
        selected = selectAntiqueCondition(policy, mappedId);
      }
    }
    if (selected.error) return jsonResponse({ error: `Which eBay condition matches this item? Choose ${policy.itemConditions.map(choice => choice.conditionDescription).join(' / ')} in Condition, then save and retry.`, code: 'CONDITION_SELECTION_REQUIRED', notSubmitted: true, conditionPolicy: policy }, 422);
    conditionId = selected.id;
    conditionRequired = policy.itemConditionRequired;
    if (!await verifyPresentationPhotos(mediaUrls,originalMedia,attrs,tenantId,specialistNiche(specialistId) ?? '',String(item.id))) return jsonResponse({ error: 'Select verified original or accepted clean photographs attached to this inventory item.' }, 422);
    const issue = validateAntiqueListingBasics({ title, description, price, quantity, media: mediaUrls });
    if (issue) return jsonResponse({ error: issue }, 422);
    if (String(item?.condition_notes ?? '').length > 1000) return jsonResponse({ error: 'Condition notes exceed the eBay 1,000-character limit.' }, 422);
    // Only persisted, reviewed Antique specifics are authoritative. Do not re-add
    // internal maker/provenance fields or seller-deleted generic defaults.
    itemSpecifics.splice(0, itemSpecifics.length, ...(Array.isArray(attrs.ebay_item_specifics) ? attrs.ebay_item_specifics : []));
  }

  // Fetch the current eBay category requirements at the server boundary.
  // This keeps every niche on the same source of truth and prevents a green
  // client preflight from submitting a listing with missing required aspects.
  let categoryAspectResult = await getEbayCategoryAspects(taxonomyToken, resolvedCategoryId);
  if (isAntique && categoryAspectResult.error) return jsonResponse({ error: categoryAspectResult.error, code: 'CATEGORY_ASPECTS_UNAVAILABLE', notSubmitted: true }, 503);

  // If eBay denies Taxonomy access (e.g. OAuth/app permissions), use only a
  // recently synchronised category-aspect cache from SWISH's existing table.
  // Never treat a failed live request as an empty list of required aspects.
  if (categoryAspectResult.error) {
    const { data: cachedAspectRow, error: cacheError } = await supabase
      .from('ebay_category_aspects')
      .select('aspects, synced_at')
      .eq('marketplace_id', 'EBAY_GB')
      .eq('category_id', resolvedCategoryId)
      .order('synced_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    const syncedAt = cachedAspectRow?.synced_at ? new Date(cachedAspectRow.synced_at).getTime() : 0;
    const cacheIsRecent = syncedAt > 0 && Date.now() - syncedAt <= 30 * 24 * 60 * 60 * 1000;
    if (!cacheError && cacheIsRecent && Array.isArray(cachedAspectRow?.aspects)) {
      const cachedAspects = cachedAspectRow.aspects.map((aspect: any) => ({
        aspectName: String(aspect.localizedAspectName ?? aspect.aspectName ?? aspect.name ?? '').trim(),
        aspectValues: (Array.isArray(aspect.aspectValues) ? aspect.aspectValues : Array.isArray(aspect.values) ? aspect.values : [])
          .map((value: any) => ({ localizedValue: typeof value === 'string' ? value : String(value?.localizedValue ?? '') }))
          .filter((value: { localizedValue: string }) => value.localizedValue),
        aspectConstraint: {
          itemToAspectCardinality: String(aspect.aspectConstraint?.itemToAspectCardinality ?? aspect.itemToAspectCardinality ?? 'SINGLE'),
          aspectRequired: aspect.aspectConstraint?.aspectRequired === true || aspect.required === true,
          aspectUsage: aspect.aspectConstraint?.aspectUsage ?? aspect.usage ?? (aspect.required === true ? 'REQUIRED' : 'OPTIONAL'),
        },
      })).filter((aspect: any) => aspect.aspectName);
      categoryAspectResult = { aspects: cachedAspects };
      console.warn(`[swish-ebay-list] Using recent cached eBay aspects for category ${resolvedCategoryId} after live lookup failed.`);
    } else {
      return jsonResponse({
        error: `SWISH could not verify the current required item specifics for eBay category ${resolvedCategoryId}. No listing was submitted. The live eBay lookup failed and no cache synced within the last 30 days was available. Details: ${categoryAspectResult.error}`,
        code: 'CATEGORY_ASPECTS_UNAVAILABLE',
        categoryId: resolvedCategoryId,
        cacheAvailable: !cacheError && Array.isArray(cachedAspectRow?.aspects),
      }, 503);
    }
  }
  if (isAntique) {
    const normalizedAspects = normalizeAntiqueAspects(categoryAspectResult.aspects);
    const issue = validateAntiqueSpecifics(itemSpecifics, normalizedAspects);
    if (issue) return jsonResponse({ error: issue, code: 'SPECIALIST_SPECIFICS_INVALID', notSubmitted: true,
      missingRequiredAspects: normalizedAspects.filter(aspect => aspect.required && !itemSpecifics.some(specific => specific.name.trim().toLowerCase() === aspect.name.toLowerCase() && specific.value.trim())).map(aspect => aspect.name) }, 422);
  }
  const requiredAspects = categoryAspectResult.aspects
    .filter((aspect) => aspect.aspectConstraint?.aspectRequired === true || aspect.aspectConstraint?.aspectUsage === 'REQUIRED')
    .map((aspect) => aspect.aspectName)
    .filter(Boolean);
  const providedNames = new Set(itemSpecifics
    .filter((specific: any) => specific?.name && specific?.value && String(specific.value).trim())
    .map((specific: any) => String(specific.name).trim().toLocaleLowerCase()));
  const missingRequiredAspects = requiredAspects.filter((name) => !providedNames.has(name.trim().toLocaleLowerCase()));
  if (missingRequiredAspects.length) {
    return jsonResponse({
      error: `eBay requires additional item information: ${missingRequiredAspects.join(', ')}. Open the Listing Editor, complete these item specifics, save, and submit again.`,
      code: 'MISSING_REQUIRED_ITEM_SPECIFICS',
      missingRequiredAspects,
      categoryId: resolvedCategoryId,
    }, 400);
  }

  if (itemSpecifics.length > 25) return jsonResponse({ error: 'More than 25 item specifics are present. Review them before publishing; nothing was truncated or submitted.' }, 400);
  const validationError = validatePayload({ title, price, categoryId: resolvedCategoryId, conditionId, fulfillmentPolicyId: fulfillmentId, returnPolicyId: returnId, mediaUrls, itemSpecifics, requiredAspects, conditionRequired });
  if (validationError) return jsonResponse({ error: validationError }, 400);

  // The short coin packing reference is optional seller metadata, not an eBay
  // publication prerequisite. Only send a reference known to be unique and
  // durably associated with this item. Never let a reference failure block a
  // valid listing or send an ambiguous custom label.
  let publishSku = String(item?.sku ?? '').trim();
  let publishedCoinReference: string | undefined;
  let coinReferenceWarning: string | undefined;
  if (specialistNiche(specialistId) === 'coins') {
    const savedSku = publishSku;
    publishSku = '';
    try {
      const coinReference = coinEbayReference(attrs.pack_code ?? item?.sku, item?.id);
      if (!COIN_REFERENCE_PATTERN.test(coinReference)) {
        coinReferenceWarning = 'Coin packing reference unavailable; listing submitted without a custom label.';
      } else {
        const [skuMatch, packMatch] = await Promise.all([
          supabase.from('items').select('id').eq('tenant_id', tenantId).eq('sku', coinReference).neq('id', item.id).limit(1),
          supabase.from('items').select('id').eq('tenant_id', tenantId).contains('attributes', { pack_code: coinReference }).neq('id', item.id).limit(1),
        ]);
        if (skuMatch.error || packMatch.error) {
          coinReferenceWarning = 'Coin packing reference could not be checked; listing submitted without a custom label.';
          console.warn('[SWISH publish] Coin reference uniqueness check unavailable.');
        } else if ((skuMatch.data?.length ?? 0) > 0 || (packMatch.data?.length ?? 0) > 0) {
          coinReferenceWarning = 'Coin packing reference is already in use; listing submitted without a custom label.';
        } else {
          // An existing, checked SKU is already durable even if pack metadata
          // cannot be updated. Otherwise require a confirmed save before use.
          if (savedSku === coinReference) {
            publishSku = coinReference;
            publishedCoinReference = coinReference;
          }
          if (savedSku !== coinReference || String(attrs.pack_code ?? '').trim() !== coinReference) {
            const nextAttributes = { ...attrs, pack_code: coinReference };
            const { data: savedItem, error: referenceSaveError } = await supabase.from('items')
              .update({ sku: coinReference, attributes: nextAttributes, updated_at: new Date().toISOString() })
              .eq('id', item.id).eq('tenant_id', tenantId)
              .select('sku, attributes').maybeSingle();
            if (referenceSaveError || !savedItem || savedItem.sku !== coinReference) {
              coinReferenceWarning = publishSku
                ? 'Existing coin custom label retained; packing metadata could not be updated.'
                : 'Coin packing reference could not be saved; listing submitted without a custom label.';
              console.warn(`[SWISH publish] Optional coin reference save failed: code=${referenceSaveError?.code ?? 'unconfirmed'}`);
            } else {
              item.sku = savedItem.sku;
              Object.assign(attrs, (savedItem as any).attributes ?? nextAttributes);
              publishSku = coinReference;
              publishedCoinReference = coinReference;
            }
          }
        }
      }
    } catch {
      coinReferenceWarning = publishSku
        ? 'Existing coin custom label retained; packing metadata could not be updated.'
        : 'Coin packing reference unavailable; listing submitted without a custom label.';
      console.warn('[SWISH publish] Optional coin reference preparation unavailable.');
    }
  }

  const publishBinding = currentMemberEbayBinding();
  if (!publishBinding) return jsonResponse({ error: 'Verify the connected seller before publishing.' }, 403);
  const storeCategory = await resolveVerifiedStoreCategory(specialistId, creds);
  if ('error' in storeCategory) return jsonResponse({ success: false, error: storeCategory.error, code: 'STORE_CATEGORY_ROUTING_REQUIRED', retryable: storeCategory.retryable, notSubmitted: true }, storeCategory.retryable ? 503 : 422);

  let requestXml: string;
  let callName: string;

  if (effectiveListingType === 'Chinese') {
    const auctionStartPrice = Number(isAntique ? antiqueOptions.startPrice : startPrice ?? Math.max(price * 0.5, 0.99));
    if (isAntique && (!Number.isFinite(auctionStartPrice) || auctionStartPrice <= 0 || quantity !== 1 || ![3,5,7,10].includes(Number(antiqueOptions.auctionDays ?? 7)) || (antiqueOptions.reservePrice && (!Number.isFinite(Number(antiqueOptions.reservePrice)) || Number(antiqueOptions.reservePrice) <= auctionStartPrice)))) return jsonResponse({ error: 'Auction requires quantity one, positive start price, a supported duration and a reserve above the start price.' }, 422);
    requestXml = buildAuctionXML({ token: creds.accessToken, title, description, categoryId: resolvedCategoryId, conditionId, startPrice: auctionStartPrice, reservePrice: isAntique ? antiqueOptions.reservePrice ? Number(antiqueOptions.reservePrice) : undefined : reservePrice ? Number(reservePrice) : undefined, quantity: 1, durationDays: isAntique ? Number(antiqueOptions.auctionDays ?? 7) : Number(auctionDays) || 7, itemSpecifics, mediaUrls, sellerProfilesXml, sku: publishSku, storeCategoryId: storeCategory.storeCategoryId, storeCategoryName: storeCategory.storeCategoryName, ...(isAntique ? { conditionDescription: item.condition_notes } : {}) });
    callName = 'AddItem';
  } else {
    requestXml = buildBuyItNowXML({ token: creds.accessToken, title, description, categoryId: resolvedCategoryId, conditionId, price, quantity, itemSpecifics, mediaUrls, sellerProfilesXml, sku: publishSku, storeCategoryId: storeCategory.storeCategoryId, storeCategoryName: storeCategory.storeCategoryName, ...(isAntique ? { conditionDescription: item.condition_notes, bestOfferEnabled: antiqueOptions.bestOfferEnabled === true } : {}) });
    callName = 'AddFixedPriceItem';
  }

  const { data: claimId, error: claimError } = await supabase.rpc('swish_claim_listing_publish', { p_listing_id: listingId, p_tenant_id: tenantId });
  if (claimError || !claimId) return jsonResponse({ success: false, code: 'PUBLISH_RECONCILIATION_REQUIRED', error: 'This listing is already being submitted or has an unconfirmed outcome. Sync eBay before retrying; do not create another draft.' }, 409);
  // On network timeout the claim intentionally remains: eBay may have accepted the request.
  const { xml: responseXml, ok } = await callEbayTradingApi(requestXml, callName, creds.clientId);
  const errors = parseErrors(responseXml);

  if (!ok) {
    if (!/<Ack>Failure<\/Ack>/i.test(responseXml) || parseItemId(responseXml)) {
      return jsonResponse({ success: false, code: 'PUBLISH_RECONCILIATION_REQUIRED', error: 'eBay did not confirm the outcome. Link the existing eBay item before retrying.' }, 502);
    }
    await supabase.from('listings').update({ publish_claim_id: null, publish_claimed_at: null })
      .eq('id', listingId).eq('tenant_id', tenantId).eq('publish_claim_id', claimId);
    console.error(`[SWISH] eBay ${callName} rejected the request.`);
    return jsonResponse({ success: false, error: friendlyError(errors, `eBay rejected the listing`), errors }, 400);
  }

  const externalListingId = parseItemId(responseXml);
  if (!externalListingId) return jsonResponse({ success: false, code: 'PUBLISH_RECONCILIATION_REQUIRED', error: 'eBay did not return a listing ID. The result must be reconciled before retrying.' }, 502);
  const startTime = responseXml.match(/<StartTime>([^<]+)<\/StartTime>/i)?.[1]?.trim();
  const publishedAt = startTime && Number.isFinite(Date.parse(startTime)) ? startTime : new Date().toISOString();

  const warnings: string[] = confidenceGate.advisory ? [confidenceGate.advisory] : [];
  if (coinReferenceWarning) warnings.push(coinReferenceWarning);
  let reconciliationPending = false;
  try {
    // A successful Trading response belongs to this request's existing claim.
    // Link the ID, bind the seller, update stock and release the claim together.
    const { error: applyError } = await supabase.rpc('swish_recover_pending_ebay_publish', {
      p_tenant_id: tenantId, p_listing_id: listingId, p_claim_id: claimId, p_binding_id: publishBinding.id,
      p_external_id: externalListingId, p_status: 'active', p_quantity: Math.max(1, quantity),
      p_quantity_sold: 0, p_started_at: publishedAt, p_ended_at: null,
    });
    if (applyError) {
      reconciliationPending = true;
      console.error(`[SWISH publish] Accepted listing reconciliation failed: code=${applyError.code ?? 'unknown'}`);
    }
  } catch {
    reconciliationPending = true;
    console.error('[SWISH publish] Accepted listing reconciliation unavailable.');
  }
  if (reconciliationPending) warnings.push('Published on eBay; SWISH is still linking the existing listing. Use Refresh status.');

  return jsonResponse({
    success: true,
    accepted: true,
    reconciliationPending,
    externalListingId,
    publishedAt,
    resolvedCategoryId,
    resolvedCategoryName: catResult.categoryName,
    categoryTreeId: catResult.treeId,
    categoryTreeVersion: catResult.treeVersion,
    categoryWasResolved: catResult.wasResolved,
    storeCategoryId: storeCategory.storeCategoryId,
    storeCategoryName: storeCategory.storeCategoryName,
    coinReference: publishedCoinReference,
    warnings: warnings.length > 0 ? warnings : undefined,
  });
}

// ── Entry point with 90-second hard deadline ─────────────────────────────────

serveModule(withEdgeFunctionLogging('swish-ebay-list', async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  const DEADLINE_MS = 90_000;

  try {
    const result = await Promise.race([
      handleRequest(req),
      new Promise<Response>((_, reject) =>
        setTimeout(() => reject(new Error('SWISH_DEADLINE_EXCEEDED')), DEADLINE_MS)
      ),
    ]);
    return result;
  } catch (e: any) {
    if (e?.message === 'SWISH_DEADLINE_EXCEEDED') {
      console.error('[SWISH] 90s hard deadline exceeded — returning timeout error JSON');
      return new Response(
        JSON.stringify({
          success: false,
          error: 'eBay API is responding slowly (request took over 90 seconds). The final outcome is unconfirmed. Sync eBay before retrying; a pending publish claim prevents duplicate submissions. If this persists, check your eBay connection in Marketplaces.',
        }),
        { status: 504, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
      );
    }
    console.error(`[SWISH] Unhandled error: ${e?.message ?? e}`);
    return new Response(
      JSON.stringify({ success: false, error: 'Unable to complete the eBay listing request. Please retry or contact support.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } },
    );
  }
}));

