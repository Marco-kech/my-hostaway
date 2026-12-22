<?php
/**
 * Plugin Name: DPM Hostaway Widgets
 * Description: Affiche la présentation (photos, caractéristiques, description), le calendrier de disponibilités et le catalogue d'upsells de My Hostaway sur les fiches biens DPM Conciergerie — tout tiré en direct depuis My Hostaway via l'UUID du bien. Crée aussi automatiquement la page « Bien » de chaque bien mis en ligne dans My Hostaway (synchro horaire).
 * Version: 1.2
 * Author: DPM Consulting Group
 */

if (!defined('ABSPATH')) exit;

/* ============================================================
 *  Réglages My Hostaway (Supabase)
 *  La clé ci-dessous est la clé PUBLIQUE (publishable) — la même
 *  que dans les widgets front. Elle ne donne accès qu'aux données
 *  publiques des biens. Aucun mot de passe ici.
 * ============================================================ */
define('DPM_SB_URL',  'https://eztwwzzjzwmhfzmcafyu.supabase.co');
define('DPM_SB_KEY',  'sb_publishable_v8lL0wuTAC7uHpuNuzE8WQ_O8vIOgg4');
define('DPM_TENANT',  '09fb70fb-ad5d-42aa-9dd2-868248d9b83e');

// Enqueue scripts on dpm_bien single pages
add_action('wp_enqueue_scripts', function() {
    if (is_singular('dpm_bien')) {
        // Version horodatée (change chaque heure) pour que les mises à jour des widgets ne restent pas en cache
        $ver = '1.2.' . gmdate('YmdH');
        $base = 'https://marco-kech.github.io/my-hostaway/';
        wp_enqueue_script('dpm-widget-fiche',    $base . 'widget-fiche.js',    array(), $ver, true);
        wp_enqueue_script('dpm-widget-calendar', $base . 'widget-calendar.js', array(), $ver, true);
        wp_enqueue_script('dpm-widget-upsells',  $base . 'widget-upsells.js',  array(), $ver, true);
    }
});

// Append widget containers at the end of dpm_bien content
add_filter('the_content', function($content) {
    if (!is_singular('dpm_bien')) return $content;

    // Get the Supabase bien_id from post meta
    $bien_id = get_post_meta(get_the_ID(), '_dpm_supabase_bien_id', true);

    // If no Supabase ID stored, use a default mapping
    if (empty($bien_id)) {
        // Map WordPress post IDs to Supabase IDs
        $mapping = array(
            110 => '409a2e94-c00d-4b1a-ba47-5b1ea1d25755', // L'appartement de la Môme
        );
        $bien_id = isset($mapping[get_the_ID()]) ? $mapping[get_the_ID()] : '';
    }

    if (empty($bien_id)) return $content;

    $bien_id_safe = esc_attr($bien_id);

    $widgets = '
    <div style="margin-top: 30px;">
        <div id="dpm-fiche" data-bien-id="' . $bien_id_safe . '"></div>
    </div>

    <div style="margin-top: 40px; padding-top: 30px; border-top: 2px solid #C9A227;">
        <h2 style="font-family: Cormorant Garamond, Georgia, serif; color: #14352A;">Disponibilités</h2>
        <p style="color: #666; margin-bottom: 20px;">Consultez le calendrier ci-dessous pour vérifier les disponibilités et planifier votre séjour.</p>
        <div id="dpm-calendar" data-bien-id="' . $bien_id_safe . '"></div>
    </div>

    <div style="margin-top: 40px; padding-top: 30px; border-top: 2px solid #C9A227;">
        <h2 style="font-family: Cormorant Garamond, Georgia, serif; color: #14352A;">Nos prestations</h2>
        <p style="color: #666; margin-bottom: 20px;">Découvrez les services et activités que nous proposons pour agrémenter votre séjour à Marrakech.</p>
        <div id="dpm-upsells" data-bien-id="' . $bien_id_safe . '"></div>
    </div>';

    return $content . $widgets;
}, 20);

// Add meta box to dpm_bien editor for Supabase ID
add_action('add_meta_boxes', function() {
    add_meta_box(
        'dpm_supabase_id',
        'My Hostaway — ID Supabase',
        function($post) {
            $value = get_post_meta($post->ID, '_dpm_supabase_bien_id', true);
            wp_nonce_field('dpm_supabase_nonce', 'dpm_supabase_nonce');
            echo '<p><label>ID du bien dans My Hostaway (Supabase UUID) :</label></p>';
            echo '<input type="text" name="dpm_supabase_bien_id" value="' . esc_attr($value) . '" style="width:100%" placeholder="ex: 409a2e94-c00d-4b1a-ba47-5b1ea1d25755">';
            echo '<p class="description">Collez ici l\'ID du bien tel qu\'il apparaît dans My Hostaway. Les widgets calendrier et upsells s\'afficheront automatiquement.</p>';
        },
        'dpm_bien',
        'side'
    );
});

add_action('save_post_dpm_bien', function($post_id) {
    if (!isset($_POST['dpm_supabase_nonce']) || !wp_verify_nonce($_POST['dpm_supabase_nonce'], 'dpm_supabase_nonce')) return;
    if (defined('DOING_AUTOSAVE') && DOING_AUTOSAVE) return;
    if (isset($_POST['dpm_supabase_bien_id'])) {
        update_post_meta($post_id, '_dpm_supabase_bien_id', sanitize_text_field($_POST['dpm_supabase_bien_id']));
    }
});

/* ============================================================
 *  SYNCHRO AUTOMATIQUE DES BIENS
 *  Lit la liste des biens « en ligne » dans My Hostaway et crée
 *  la page « Bien » (dpm_bien) manquante, avec le bon UUID.
 *  - Ne crée que ce qui manque. Ne modifie rien d'existant.
 *  - Ne supprime jamais une page (même si un bien passe hors ligne).
 *  - Évite les doublons : rapproche par UUID, puis par titre
 *    (et renseigne alors l'UUID manquant sur la page existante).
 * ============================================================ */
function dpm_sync_biens() {
    $resp = wp_remote_post(DPM_SB_URL . '/rest/v1/rpc/biens_publics', array(
        'headers' => array(
            'apikey'        => DPM_SB_KEY,
            'Authorization' => 'Bearer ' . DPM_SB_KEY,
            'Content-Type'  => 'application/json',
        ),
        'body'    => wp_json_encode(array('p_tenant' => DPM_TENANT)),
        'timeout' => 20,
    ));
    if (is_wp_error($resp)) return array('error' => $resp->get_error_message());
    $code  = wp_remote_retrieve_response_code($resp);
    $biens = json_decode(wp_remote_retrieve_body($resp), true);
    if ($code !== 200 || !is_array($biens)) return array('error' => 'HTTP ' . $code);

    // Index des pages « Bien » existantes : par UUID et par titre normalisé
    $existing = get_posts(array('post_type' => 'dpm_bien', 'post_status' => 'any', 'numberposts' => -1));
    $by_uuid = array(); $by_title = array();
    foreach ($existing as $p) {
        $m = get_post_meta($p->ID, '_dpm_supabase_bien_id', true);
        if (!empty($m)) $by_uuid[$m] = $p->ID;
        $by_title[ mb_strtolower(trim($p->post_title)) ] = $p->ID;
    }

    $crees = array(); $adoptes = array(); $existants = 0;
    foreach ($biens as $b) {
        if (empty($b['id'])) continue;
        $uuid = sanitize_text_field($b['id']);
        $nom  = isset($b['nom']) ? trim($b['nom']) : '';
        if ($nom === '') $nom = 'Bien ' . substr($uuid, 0, 8);

        // 1) Déjà rattachée par UUID → rien à faire
        if (isset($by_uuid[$uuid])) { $existants++; continue; }

        // 2) Une page du même titre existe mais sans UUID → on la rattache
        $key = mb_strtolower($nom);
        if (isset($by_title[$key])) {
            update_post_meta($by_title[$key], '_dpm_supabase_bien_id', $uuid);
            $by_uuid[$uuid] = $by_title[$key];
            $adoptes[] = $nom;
            continue;
        }

        // 3) Rien → on crée la page
        $pid = wp_insert_post(array(
            'post_type'   => 'dpm_bien',
            'post_status' => 'publish',
            'post_title'  => $nom,
        ), true);
        if (!is_wp_error($pid) && $pid) {
            update_post_meta($pid, '_dpm_supabase_bien_id', $uuid);
            $by_uuid[$uuid] = $pid;
            $by_title[$key] = $pid;
            $crees[] = $nom;
        }
    }

    update_option('dpm_last_sync', array(
        't'         => current_time('mysql'),
        'crees'     => $crees,
        'adoptes'   => $adoptes,
        'existants' => $existants,
    ));
    return array('crees' => $crees, 'adoptes' => $adoptes, 'existants' => $existants);
}

// Tâche planifiée horaire
add_action('dpm_sync_biens_cron', 'dpm_sync_biens');
add_action('init', function() {
    if (!wp_next_scheduled('dpm_sync_biens_cron')) {
        wp_schedule_event(time() + 120, 'hourly', 'dpm_sync_biens_cron');
    }
});

// À l'activation : planifie + fait une première synchro tout de suite
register_activation_hook(__FILE__, function() {
    if (!wp_next_scheduled('dpm_sync_biens_cron')) {
        wp_schedule_event(time() + 120, 'hourly', 'dpm_sync_biens_cron');
    }
    if (function_exists('dpm_sync_biens')) dpm_sync_biens();
});

// À la désactivation : retire la tâche planifiée
register_deactivation_hook(__FILE__, function() {
    $ts = wp_next_scheduled('dpm_sync_biens_cron');
    if ($ts) wp_unschedule_event($ts, 'dpm_sync_biens_cron');
});

// Page d'admin : Outils → Sync biens DPM (avec bouton « Synchroniser maintenant »)
add_action('admin_menu', function() {
    add_management_page('Sync biens DPM', 'Sync biens DPM', 'manage_options', 'dpm-sync-biens', 'dpm_sync_biens_page');
});
function dpm_sync_biens_page() {
    if (!current_user_can('manage_options')) return;
    if (isset($_POST['dpm_sync_now']) && check_admin_referer('dpm_sync_now_action')) {
        $r = dpm_sync_biens();
        if (isset($r['error'])) {
            echo '<div class="notice notice-error"><p>Erreur de synchro : ' . esc_html($r['error']) . '</p></div>';
        } else {
            $n = count($r['crees']); $a = count($r['adoptes']);
            echo '<div class="notice notice-success"><p>Synchro effectuée : '
               . intval($n) . ' page(s) créée(s)' . ($n ? ' (' . esc_html(implode(', ', $r['crees'])) . ')' : '')
               . ', ' . intval($a) . ' rattachée(s)' . ($a ? ' (' . esc_html(implode(', ', $r['adoptes'])) . ')' : '')
               . ', ' . intval($r['existants']) . ' déjà en place.</p></div>';
        }
    }
    $last = get_option('dpm_last_sync');
    echo '<div class="wrap"><h1>Synchronisation des biens DPM</h1>';
    echo '<p>Crée automatiquement, à partir de My Hostaway, la page « Bien » de chaque bien <b>en ligne</b> qui n\'existe pas encore sur le site. La synchro tourne toute seule toutes les heures. Les pages existantes ne sont jamais modifiées ni supprimées.</p>';
    echo '<form method="post">';
    wp_nonce_field('dpm_sync_now_action');
    echo '<p><button class="button button-primary" name="dpm_sync_now" value="1">Synchroniser maintenant</button></p>';
    echo '</form>';
    if ($last && is_array($last)) {
        echo '<p><em>Dernière synchro : ' . esc_html($last['t'])
           . ' — ' . intval(count((array)($last['crees'] ?? array()))) . ' créée(s), '
           . intval(count((array)($last['adoptes'] ?? array()))) . ' rattachée(s), '
           . intval($last['existants'] ?? 0) . ' en place.</em></p>';
    }
    echo '</div>';
}
