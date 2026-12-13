<?php
/**
 * Plugin Name: DPM Hostaway Widgets
 * Description: Affiche la présentation (photos, caractéristiques, description), le calendrier de disponibilités et le catalogue d'upsells de My Hostaway sur les fiches biens DPM Conciergerie — tout tiré en direct depuis My Hostaway via l'UUID du bien.
 * Version: 1.1
 * Author: DPM Consulting Group
 */

if (!defined('ABSPATH')) exit;

// Enqueue scripts on dpm_bien single pages
add_action('wp_enqueue_scripts', function() {
    if (is_singular('dpm_bien')) {
        // Version horodatée (change chaque heure) pour que les mises à jour des widgets ne restent pas en cache
        $ver = '1.1.' . gmdate('YmdH');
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
