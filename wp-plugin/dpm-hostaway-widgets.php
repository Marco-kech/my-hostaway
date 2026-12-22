<?php
/**
 * Plugin Name: DPM Hostaway Widgets
 * Description: Affiche la présentation (photos, caractéristiques, description), le calendrier de disponibilités et le catalogue d'upsells de My Hostaway sur les fiches biens DPM Conciergerie — tout tiré en direct depuis My Hostaway via l'UUID du bien. Fournit aussi une route pour publier un bien sur le site depuis My Hostaway (bouton « Publier sur le site DPM »).
 * Version: 1.3
 * Author: DPM Consulting Group
 */

if (!defined('ABSPATH')) exit;

// Enqueue scripts on dpm_bien single pages
add_action('wp_enqueue_scripts', function() {
    if (is_singular('dpm_bien')) {
        // Version horodatée (change chaque heure) pour que les mises à jour des widgets ne restent pas en cache
        $ver = '1.3.' . gmdate('YmdH');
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
 *  Route REST : publier un bien sur le site depuis My Hostaway
 *  POST /wp-json/dpm/v1/publier-bien  { uuid, nom }
 *  Authentification : WordPress Application Password (Basic Auth),
 *  envoyée par l'utilitaire serveur de My Hostaway. L'appelant doit
 *  pouvoir éditer les publications (edit_posts).
 *  - Crée la page « Bien » (dpm_bien) si elle n'existe pas, avec l'UUID.
 *  - Si elle existe déjà (par UUID, ou par titre), ne crée pas de doublon :
 *    renseigne l'UUID au besoin et renvoie la page existante.
 *  - Ne supprime et ne réécrit jamais une page existante.
 * ============================================================ */
add_action('rest_api_init', function() {
    register_rest_route('dpm/v1', '/publier-bien', array(
        'methods'             => 'POST',
        'permission_callback' => function() { return current_user_can('edit_posts'); },
        'callback'            => 'dpm_rest_publier_bien',
    ));
});

function dpm_rest_publier_bien($req) {
    $uuid = sanitize_text_field((string) $req->get_param('uuid'));
    $nom  = trim((string) $req->get_param('nom'));
    if ($uuid === '') return new WP_Error('no_uuid', 'UUID manquant', array('status' => 400));
    if ($nom === '')  $nom = 'Bien ' . substr($uuid, 0, 8);

    // 1) Déjà rattachée par UUID ?
    $found = get_posts(array(
        'post_type'   => 'dpm_bien',
        'post_status' => 'any',
        'numberposts' => 1,
        'fields'      => 'ids',
        'meta_key'    => '_dpm_supabase_bien_id',
        'meta_value'  => $uuid,
    ));
    if (!empty($found)) {
        $pid = $found[0];
        return array('ok' => true, 'post_id' => $pid, 'created' => false, 'matched' => 'uuid',
                     'url' => get_permalink($pid), 'edit' => get_edit_post_link($pid, 'raw'));
    }

    // 2) Une page du même titre existe-t-elle (sans UUID) ? → on la rattache
    $by_title = get_posts(array(
        'post_type'   => 'dpm_bien',
        'post_status' => 'any',
        'numberposts' => 1,
        'fields'      => 'ids',
        'title'       => $nom,
    ));
    if (!empty($by_title)) {
        $pid = $by_title[0];
        update_post_meta($pid, '_dpm_supabase_bien_id', $uuid);
        return array('ok' => true, 'post_id' => $pid, 'created' => false, 'matched' => 'titre',
                     'url' => get_permalink($pid), 'edit' => get_edit_post_link($pid, 'raw'));
    }

    // 3) Sinon, on crée la page
    $pid = wp_insert_post(array(
        'post_type'   => 'dpm_bien',
        'post_status' => 'publish',
        'post_title'  => $nom,
    ), true);
    if (is_wp_error($pid)) return $pid;
    update_post_meta($pid, '_dpm_supabase_bien_id', $uuid);

    return array('ok' => true, 'post_id' => $pid, 'created' => true, 'matched' => 'nouveau',
                 'url' => get_permalink($pid), 'edit' => get_edit_post_link($pid, 'raw'));
}
