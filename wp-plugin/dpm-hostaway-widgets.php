<?php
/**
 * Plugin Name: DPM Hostaway Widgets
 * Description: Affiche la fiche (photos, caractéristiques, description), le calendrier et les upsells de My Hostaway sur les biens DPM Conciergerie, et fournit une route pour publier un bien depuis My Hostaway (bouton « 3 · Site ») en remplissant automatiquement tous les champs natifs de la fiche (type, ville, capacité, tarif, description, photo à la une, galerie).
 * Version: 1.8
 * Author: DPM Consulting Group
 */

if (!defined('ABSPATH')) exit;

// Enqueue scripts on dpm_bien single pages
add_action('wp_enqueue_scripts', function() {
    if (is_singular('dpm_bien')) {
        $ver = '1.4.' . gmdate('YmdH');
        $base = 'https://marco-kech.github.io/my-hostaway/';
        wp_enqueue_script('dpm-widget-fiche',    $base . 'widget-fiche.js',    array(), $ver, true);
        wp_enqueue_script('dpm-widget-calendar', $base . 'widget-calendar.js', array(), $ver, true);
        wp_enqueue_script('dpm-widget-upsells',  $base . 'widget-upsells.js',  array(), $ver, true);
    }
});

// Append widget containers at the end of dpm_bien content
add_filter('the_content', function($content) {
    if (!is_singular('dpm_bien')) return $content;
    $bien_id = get_post_meta(get_the_ID(), '_dpm_supabase_bien_id', true);
    if (empty($bien_id)) {
        $mapping = array( 110 => '409a2e94-c00d-4b1a-ba47-5b1ea1d25755' );
        $bien_id = isset($mapping[get_the_ID()]) ? $mapping[get_the_ID()] : '';
    }
    if (empty($bien_id)) return $content;
    $bien_id_safe = esc_attr($bien_id);
    $widgets = '
    <div style="margin-top: 30px;"><div id="dpm-fiche" data-bien-id="' . $bien_id_safe . '"></div></div>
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

// Meta box : ID Supabase
add_action('add_meta_boxes', function() {
    add_meta_box('dpm_supabase_id', 'My Hostaway — ID Supabase', function($post) {
        $value = get_post_meta($post->ID, '_dpm_supabase_bien_id', true);
        wp_nonce_field('dpm_supabase_nonce', 'dpm_supabase_nonce');
        echo '<p><label>ID du bien dans My Hostaway (Supabase UUID) :</label></p>';
        echo '<input type="text" name="dpm_supabase_bien_id" value="' . esc_attr($value) . '" style="width:100%" placeholder="ex: 409a2e94-c00d-4b1a-ba47-5b1ea1d25755">';
        echo '<p class="description">Collez ici l\'ID du bien tel qu\'il apparaît dans My Hostaway. Les widgets calendrier et upsells s\'afficheront automatiquement.</p>';
    }, 'dpm_bien', 'side');
});
add_action('save_post_dpm_bien', function($post_id) {
    if (!isset($_POST['dpm_supabase_nonce']) || !wp_verify_nonce($_POST['dpm_supabase_nonce'], 'dpm_supabase_nonce')) return;
    if (defined('DOING_AUTOSAVE') && DOING_AUTOSAVE) return;
    if (isset($_POST['dpm_supabase_bien_id'])) {
        update_post_meta($post_id, '_dpm_supabase_bien_id', sanitize_text_field($_POST['dpm_supabase_bien_id']));
    }
});

/* ============================================================
 *  Route REST : publier un bien complet sur le site depuis My Hostaway
 *  POST /wp-json/dpm/v1/publier-bien
 *    { uuid, nom, content, meta:{dpm_type,...}, photos:[urls] }
 *  Remplit : titre, ID Supabase, contenu (description), champs natifs
 *  de la fiche (dpm_type, dpm_ville, dpm_capacite, dpm_prix_bas, ...),
 *  photo à la une + galerie. Ne crée pas de doublon, ne supprime rien.
 * ============================================================ */
add_action('rest_api_init', function() {
    register_rest_route('dpm/v1', '/publier-bien', array(
        'methods'             => 'POST',
        'permission_callback' => function() { return current_user_can('edit_posts'); },
        'callback'            => 'dpm_rest_publier_bien',
    ));
    register_rest_route('dpm/v1', '/debug-meta', array(
        'methods'             => 'GET',
        'permission_callback' => function() { return current_user_can('edit_posts'); },
        'callback'            => function($req){
            global $wpdb;
            $pid = intval($req->get_param('post'));
            $keys = array('dpm_eq_exterieur','dpm_eq_confort','dpm_eq_cuisine','dpm_eq_famille','dpm_eq_securite','dpm_serv_inclus','dpm_serv_option');
            $out = array();
            foreach ($keys as $k) {
                $rows = $wpdb->get_col($wpdb->prepare("SELECT meta_value FROM {$wpdb->postmeta} WHERE post_id=%d AND meta_key=%s", $pid, $k));
                $out[$k] = array('nb_rows'=>count($rows), 'raw'=>$rows, 'get_true'=>get_post_meta($pid,$k,true));
            }
            return $out;
        },
    ));
});

function dpm_rest_publier_bien($req) {
    $p    = $req->get_json_params();
    if (!is_array($p)) $p = array();
    $uuid = sanitize_text_field((string) (isset($p['uuid']) ? $p['uuid'] : ''));
    $nom  = trim((string) (isset($p['nom']) ? $p['nom'] : ''));
    if ($uuid === '') return new WP_Error('no_uuid', 'UUID manquant', array('status' => 400));
    if ($nom === '')  $nom = 'Bien ' . substr($uuid, 0, 8);

    // Trouver / créer la page
    $pid = 0; $created = false; $matched = 'nouveau';
    $found = get_posts(array('post_type'=>'dpm_bien','post_status'=>'any','numberposts'=>1,'fields'=>'ids','meta_key'=>'_dpm_supabase_bien_id','meta_value'=>$uuid));
    if (!empty($found)) { $pid = $found[0]; $matched = 'uuid'; }
    if (!$pid) {
        $byt = get_posts(array('post_type'=>'dpm_bien','post_status'=>'any','numberposts'=>1,'fields'=>'ids','title'=>$nom));
        if (!empty($byt)) { $pid = $byt[0]; $matched = 'titre'; update_post_meta($pid, '_dpm_supabase_bien_id', $uuid); }
    }
    if (!$pid) {
        $pid = wp_insert_post(array('post_type'=>'dpm_bien','post_status'=>'publish','post_title'=>$nom), true);
        if (is_wp_error($pid)) return $pid;
        update_post_meta($pid, '_dpm_supabase_bien_id', $uuid);
        $created = true;
    }

    // Contenu (description) — on ne l'écrase que si on en fournit un
    if (!empty($p['content'])) {
        wp_update_post(array('ID'=>$pid, 'post_content'=>wp_kses_post($p['content'])));
    }

    // Champs natifs de la fiche
    $champs = array();
    if (!empty($p['meta']) && is_array($p['meta'])) {
        foreach ($p['meta'] as $k=>$v) {
            if (strpos($k,'dpm_')!==0) continue;        // sécurité : seulement les champs dpm_
            if ($k==='dpm_reference') continue;          // ne pas écraser la référence auto
            if ($v===null) continue;
            if (is_array($v)) {                           // champs à cases multiples (équipements, services) : une ligne de méta par valeur (comme le thème les attend)
                delete_post_meta($pid, $k);
                foreach ($v as $x) { $s = sanitize_text_field((string)$x); if ($s!=='') add_post_meta($pid, $k, $s, false); }
            } else {
                update_post_meta($pid, $k, sanitize_text_field((string)$v));
            }
            $champs[] = $k;
        }
    }

    // Photos : photo à la une + galerie (une seule fois, pas de re-téléversement)
    $photos_ajoutees = 0;
    $galerie_actuelle = get_post_meta($pid, 'dpm_galerie', true);
    if (empty($galerie_actuelle) && !empty($p['photos']) && is_array($p['photos'])) {
        @set_time_limit(0);
        require_once ABSPATH.'wp-admin/includes/media.php';
        require_once ABSPATH.'wp-admin/includes/file.php';
        require_once ABSPATH.'wp-admin/includes/image.php';
        $ids = array();
        foreach ($p['photos'] as $i=>$url) {
            if ($i >= 15) break;                          // plafond pour éviter les délais ; les widgets affichent toutes les photos
            $url = esc_url_raw($url);
            if (!$url) continue;
            $aid = media_sideload_image($url, $pid, null, 'id');
            if (!is_wp_error($aid)) { $ids[] = $aid; }
        }
        if (!empty($ids)) {
            update_post_meta($pid, 'dpm_galerie', implode(',', $ids));
            set_post_thumbnail($pid, $ids[0]);
            $photos_ajoutees = count($ids);
        }
    }

    return array(
        'ok'=>true, 'post_id'=>$pid, 'created'=>$created, 'matched'=>$matched,
        'champs'=>count($champs), 'photos'=>$photos_ajoutees,
        'url'=>get_permalink($pid), 'edit'=>get_edit_post_link($pid, 'raw'),
    );
}
