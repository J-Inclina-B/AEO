// Generates a small, self-contained WordPress plugin ("AI Search Ready") with the
// fix pack baked in, as a .zip the owner uploads in Plugins > Add New > Upload.
// After install, settings can also be updated over the REST API with an
// application password (see wpapply.js).
import zlib from 'node:zlib';
import { findPlaceholders } from './fixpack.js';

export function phpString(s) {
    return `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
}

export function pluginPhp(config) {
    const json = JSON.stringify(config);
    return `<?php
/**
 * Plugin Name: AI Search Ready
 * Description: Lets ChatGPT, Claude and Perplexity read and cite this site: AI-bot rules in robots.txt, business schema, and /llms.txt. Settings: Settings > AI Search Ready.
 * Version: 1.0.0
 * Requires at least: 5.5
 * Requires PHP: 7.4
 * License: GPL-2.0-or-later
 */
if (!defined('ABSPATH')) exit;

const ASR_OPTION = 'asr_config';
const ASR_DEFAULT = ${phpString(json)};

register_activation_hook(__FILE__, function () {
    if (get_option(ASR_OPTION) === false) add_option(ASR_OPTION, json_decode(ASR_DEFAULT, true));
});

function asr_config() {
    $c = get_option(ASR_OPTION);
    return is_array($c) ? $c : json_decode(ASR_DEFAULT, true);
}

function asr_has_seo_plugin() {
    return defined('WPSEO_VERSION') || class_exists('RankMath') || defined('AIOSEO_VERSION') || defined('SEOPRESS_VERSION') || defined('THE_SEO_FRAMEWORK_VERSION');
}

// 1) robots.txt: allow AI search bots (works with WordPress's built-in robots.txt;
//    a physical robots.txt file in the site root takes priority and must be edited by hand).
add_filter('robots_txt', function ($output, $public) {
    $c = asr_config();
    $bots = array();
    if (!empty($c['allow_ai_search'])) $bots = array_merge($bots, array('OAI-SearchBot', 'ChatGPT-User', 'Claude-SearchBot', 'Claude-User', 'PerplexityBot'));
    if (!empty($c['allow_ai_training'])) $bots = array_merge($bots, array('GPTBot', 'ClaudeBot', 'Google-Extended', 'Applebot-Extended', 'CCBot', 'meta-externalagent'));
    if (!$bots || !$public) return $output;
    $output = asr_remove_agents($output, $bots);
    $block = "# Added by AI Search Ready\\n";
    foreach ($bots as $b) $block .= "User-agent: $b\\n";
    $block .= "Allow: /\\n\\n";
    return $block . $output;
}, 99, 2);

// Removes the given bots from any group that other plugins added (e.g. a
// "Disallow: /" for OAI-SearchBot), keeping every other rule as it was.
function asr_remove_agents($text, $bots) {
    $drop = array_map('strtolower', $bots);
    $lines = preg_split('/\\r?\\n/', (string) $text);
    $out = array(); $group = null; $other = array();
    $flush = function () use (&$group, &$out) {
        if ($group === null) return;
        if ($group['agents']) {
            foreach ($group['agents'] as $a) $out[] = $a;
            foreach ($group['rules'] as $r) $out[] = $r;
            $out[] = '';
        }
        $group = null;
    };
    $last_agent = false;
    foreach ($lines as $line) {
        $bare = trim(preg_replace('/#.*$/', '', $line));
        if (preg_match('/^user-agent\\s*:\\s*(.+)$/i', $bare, $m)) {
            if ($group === null || !$last_agent) { $flush(); $group = array('agents' => array(), 'rules' => array()); }
            if (!in_array(strtolower(trim($m[1])), $drop, true)) $group['agents'][] = $line;
            $last_agent = true;
        } elseif (preg_match('/^(allow|disallow|crawl-delay)\\s*:/i', $bare)) {
            if ($group !== null) $group['rules'][] = $line;
            $last_agent = false;
        } elseif ($bare === '') {
            $last_agent = false;
        } else {
            $flush(); $out[] = $line; $last_agent = false;
        }
    }
    $flush();
    return preg_replace("/\\n{3,}/", "\\n\\n", implode("\\n", $out)) . "\\n";
}

// 2) /llms.txt
add_action('init', function () {
    $path = trim(wp_parse_url(isset($_SERVER['REQUEST_URI']) ? $_SERVER['REQUEST_URI'] : '', PHP_URL_PATH), '/');
    $home = trim((string) wp_parse_url(home_url('/'), PHP_URL_PATH), '/');
    $rel = $home !== '' && strpos($path, $home . '/') === 0 ? substr($path, strlen($home) + 1) : $path;
    if ($rel !== 'llms.txt') return;
    $c = asr_config();
    if (empty($c['llms_txt'])) return;
    header('Content-Type: text/plain; charset=utf-8');
    header('X-Robots-Tag: noindex');
    echo $c['llms_txt'];
    exit;
}, 0);

// 3) Schema + meta description on the homepage
add_action('wp_head', function () {
    if (!is_front_page()) return;
    $c = asr_config();
    if (!empty($c['schema'])) {
        echo "\\n<script type=\\"application/ld+json\\">" . wp_json_encode($c['schema'], JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE) . "</script>\\n";
    }
    if (!empty($c['meta_description']) && !asr_has_seo_plugin()) {
        echo '<meta name="description" content="' . esc_attr($c['meta_description']) . "\\">\\n";
    }
}, 5);

// 4) REST: read/update settings (admins only; works with application passwords)
add_action('rest_api_init', function () {
    register_rest_route('ai-search-ready/v1', '/config', array(
        array('methods' => 'GET', 'permission_callback' => function () { return current_user_can('manage_options'); },
              'callback' => function () { return asr_config(); }),
        array('methods' => 'POST', 'permission_callback' => function () { return current_user_can('manage_options'); },
              'callback' => function ($req) {
                  $new = $req->get_json_params();
                  if (!is_array($new)) return new WP_Error('bad_json', 'Expected a JSON object', array('status' => 400));
                  $allowed = array('schema', 'llms_txt', 'allow_ai_search', 'allow_ai_training', 'meta_description');
                  $c = asr_config();
                  foreach ($allowed as $k) if (array_key_exists($k, $new)) $c[$k] = $new[$k];
                  if (isset($c['llms_txt'])) $c['llms_txt'] = is_string($c['llms_txt']) ? wp_strip_all_tags($c['llms_txt']) : '';
                  if (isset($c['meta_description'])) $c['meta_description'] = is_string($c['meta_description']) ? sanitize_text_field($c['meta_description']) : '';
                  update_option(ASR_OPTION, $c);
                  return $c;
              }),
    ));
});

// 5) Settings page: view and edit the configuration as JSON
add_action('admin_menu', function () {
    add_options_page('AI Search Ready', 'AI Search Ready', 'manage_options', 'ai-search-ready', function () {
        if (isset($_POST['asr_json']) && check_admin_referer('asr_save')) {
            $new = json_decode(wp_unslash($_POST['asr_json']), true);
            if (is_array($new)) { update_option(ASR_OPTION, $new); echo '<div class="updated"><p>Saved.</p></div>'; }
            else echo '<div class="error"><p>That is not valid JSON. Nothing was saved.</p></div>';
        }
        echo '<div class="wrap"><h1>AI Search Ready</h1><p>Check: <a href="' . esc_url(home_url('/robots.txt')) . '" target="_blank">robots.txt</a> · <a href="' . esc_url(home_url('/llms.txt')) . '" target="_blank">llms.txt</a></p>';
        if (asr_has_seo_plugin()) echo '<p><em>An SEO plugin is active, so this plugin leaves the meta description to it.</em></p>';
        echo '<form method="post">';
        wp_nonce_field('asr_save');
        echo '<textarea name="asr_json" rows="24" style="width:100%;font-family:monospace">' . esc_textarea(wp_json_encode(asr_config(), JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE)) . '</textarea>';
        submit_button('Save');
        echo '</form></div>';
    });
});
`;
}

// ---- minimal ZIP writer (stored, no compression needed for tiny files) ----
function dosTime(d = new Date()) {
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    return { time, date };
}

export function makeZip(files) {
    const locals = [];
    const centrals = [];
    let offset = 0;
    const { time, date } = dosTime();
    for (const [name, content] of Object.entries(files)) {
        const data = Buffer.from(content);
        const nameBuf = Buffer.from(name);
        const crc = zlib.crc32(data);
        const deflated = zlib.deflateRawSync(data);
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
        local.writeUInt16LE(8, 8); local.writeUInt16LE(time, 10); local.writeUInt16LE(date, 12);
        local.writeUInt32LE(crc, 14); local.writeUInt32LE(deflated.length, 18); local.writeUInt32LE(data.length, 22);
        local.writeUInt16LE(nameBuf.length, 26); local.writeUInt16LE(0, 28);
        locals.push(local, nameBuf, deflated);
        const central = Buffer.alloc(46);
        central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
        central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(8, 10); central.writeUInt16LE(time, 12);
        central.writeUInt16LE(date, 14); central.writeUInt32LE(crc, 16); central.writeUInt32LE(deflated.length, 20);
        central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBuf.length, 28);
        central.writeUInt32LE(offset, 42);
        centrals.push(central, nameBuf);
        offset += 30 + nameBuf.length + deflated.length;
    }
    const centralBuf = Buffer.concat(centrals);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
    end.writeUInt32LE(centralBuf.length, 12); end.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, centralBuf, end]);
}

/** Refuses to build while the schema still has [placeholders]. */
export function buildPluginZip(config) {
    const left = findPlaceholders(config.schema || {});
    if (left.length) throw new Error(`Fill in these before installing: ${left.join(', ')}`);
    const readme = `=== AI Search Ready ===\nUpload in Plugins > Add New > Upload Plugin, then Activate.\nCheck /robots.txt and /llms.txt afterwards. Settings > AI Search Ready to edit.\n`;
    return makeZip({ 'ai-search-ready/ai-search-ready.php': pluginPhp(config), 'ai-search-ready/readme.txt': readme });
}
