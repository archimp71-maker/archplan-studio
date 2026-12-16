# encoding: UTF-8
#
# ArchPlan Bridge — SketchUp geometry builder (BRIDGE_PROTOCOL.md §3, §6).
# Ruby 2.2 compatible (SketchUp Pro 2017–2026).

module ArchPlan
  module Bridge
    module Builder
      ATTR_DICT    = 'archplan'.freeze
      ATTR_GROUP   = 'group_id'.freeze
      M_TO_IN      = 39.37007874015748
      ALL_GROUPS   = %w[site mass zoning program plan study].freeze

      def self.pt3(x_m, y_m, z_m)
        Geom::Point3d.new(x_m.to_f * M_TO_IN, y_m.to_f * M_TO_IN, z_m.to_f * M_TO_IN)
      end

      def self.ensure_layer(model, name, rgb)
        layers = model.layers
        layer = layers[name] || layers.add(name)
        if rgb.is_a?(Array) && rgb.length >= 3 && layer.respond_to?(:color=)
          begin
            layer.color = Sketchup::Color.new(rgb[0].to_i, rgb[1].to_i, rgb[2].to_i)
          rescue StandardError
            # Older SketchUp / headless stub
          end
        end
        layer
      end

      def self.ensure_material(model, name, rgb, alpha)
        mats = model.materials
        mat = mats[name] || mats.add(name)
        if rgb.is_a?(Array) && rgb.length >= 3
          mat.color = Sketchup::Color.new(rgb[0].to_i, rgb[1].to_i, rgb[2].to_i)
        end
        a = alpha.nil? ? 1.0 : alpha.to_f
        a = 1.0 if a <= 0.0 || a > 1.0
        mat.alpha = a if mat.respond_to?(:alpha=)
        mat
      end

      def self.remove_groups(model, group_ids)
        ids = (group_ids && !group_ids.empty?) ? group_ids.map(&:to_s) : ALL_GROUPS
        removed = 0
        to_delete = []
        model.entities.each do |ent|
          next unless ent.is_a?(Sketchup::Group)
          gid = ent.get_attribute(ATTR_DICT, ATTR_GROUP)
          if gid && ids.include?(gid.to_s)
            to_delete << ent
          elsif ent.name && ent.name.start_with?('ArchPlan · ') && ids == ALL_GROUPS
            to_delete << ent
          end
        end
        to_delete.each do |g|
          next unless g.valid?
          g.erase!
          removed += 1
        end
        removed
      end

      def self.clear(model, group_ids = nil)
        model.start_operation('ArchPlan 지우기', true)
        removed = remove_groups(model, group_ids)
        model.commit_operation
        removed
      rescue StandardError
        model.abort_operation
        raise
      end

      def self.dedup_ring(pts_2d)
        clean = []
        pts_2d.each do |p|
          next unless p.is_a?(Array) && p.length >= 2
          x = p[0].to_f
          y = p[1].to_f
          if clean.empty? || (clean.last[0] - x).abs > 1e-4 || (clean.last[1] - y).abs > 1e-4
            clean << [x, y]
          end
        end
        if clean.length > 2 && (clean.first[0] - clean.last[0]).abs <= 1e-4 && (clean.first[1] - clean.last[1]).abs <= 1e-4
          clean.pop
        end
        clean
      end

      def self.build_prism(parent_ents, item, layer, material)
        raw_pts = item['pts']
        return false unless raw_pts.is_a?(Array) && raw_pts.length >= 3
        ring = dedup_ring(raw_pts)
        return false if ring.length < 3

        z0 = item['z0'].to_f
        z1 = item['z1'].to_f
        h_m = z1 - z0
        return false if h_m.abs < 1e-4

        grp = parent_ents.add_group
        grp.layer = layer
        grp.name = item['name'].to_s unless item['name'].to_s.empty?
        pts3 = ring.map { |p| pt3(p[0], p[1], z0) }
        face = grp.entities.add_face(pts3)
        unless face && face.valid?
          grp.erase! if grp.valid?
          return false
        end
        # Ensure normal points +Z so pushpull(positive) extrudes upward
        if face.respond_to?(:normal) && face.normal && face.normal.z < 0
          face.reverse!
        end
        face.pushpull(h_m * M_TO_IN)
        if material
          grp.entities.each do |e|
            if e.is_a?(Sketchup::Face)
              e.material = material
              e.back_material = material if e.respond_to?(:back_material=)
            end
          end
        end
        true
      rescue StandardError
        grp.erase! if defined?(grp) && grp && grp.valid?
        false
      end

      def self.build_pline(parent_ents, item, layer)
        raw_pts = item['pts']
        return false unless raw_pts.is_a?(Array) && raw_pts.length >= 2
        pts = []
        raw_pts.each do |p|
          next unless p.is_a?(Array) && p.length >= 2
          x = p[0].to_f
          y = p[1].to_f
          z = (p.length >= 3) ? p[2].to_f : 0.0
          pt = pt3(x, y, z)
          if pts.empty? || pts.last.distance(pt) > 1e-4
            pts << pt
          end
        end
        return false if pts.length < 2
        pts << pts.first if item['closed'] && pts.length >= 3
        edges = parent_ents.add_edges(pts)
        return false unless edges && !edges.empty?
        edges.each { |e| e.layer = layer if e.respond_to?(:layer=) }
        true
      rescue StandardError
        false
      end

      def self.build_text(parent_ents, item, layer)
        at = item['at']
        txt = item['text'].to_s
        return false unless at.is_a?(Array) && at.length >= 2 && !txt.empty?
        z = (at.length >= 3) ? at[2].to_f : 0.0
        t = parent_ents.add_text(txt, pt3(at[0], at[1], z))
        t.layer = layer if t && t.respond_to?(:layer=)
        true
      rescue StandardError
        false
      end

      def self.build(model, scene, requested_groups = nil, clear_existing = true)
        groups = scene['groups']
        return { 'groups' => 0, 'prisms' => 0, 'plines' => 0, 'texts' => 0, 'skipped' => 0 } unless groups.is_a?(Array)

        filter = (requested_groups && !requested_groups.empty?) ? requested_groups.map(&:to_s) : nil
        target_groups = filter ? groups.select { |g| filter.include?(g['id'].to_s) } : groups
        clear_ids = filter || target_groups.map { |g| g['id'].to_s }

        stats = { 'groups' => 0, 'prisms' => 0, 'plines' => 0, 'texts' => 0, 'skipped' => 0, 'removed' => 0 }
        model.start_operation('ArchPlan 빌드', true)
        begin
          stats['removed'] = remove_groups(model, clear_ids) if clear_existing

          target_groups.each do |grp_def|
            gid = grp_def['id'].to_s
            label = grp_def['label'].to_s
            label = gid if label.empty?
            top = model.entities.add_group
            top.name = "ArchPlan · #{label}"
            top.set_attribute(ATTR_DICT, ATTR_GROUP, gid)
            stats['groups'] += 1

            layers = grp_def['layers']
            next unless layers.is_a?(Array)
            layers.each do |ldef|
              lname = ldef['name'].to_s
              next if lname.empty?
              rgb = ldef['color']
              alpha = ldef['alpha']
              layer = ensure_layer(model, lname, rgb)
              mat = ensure_material(model, lname, rgb, alpha)
              lg = top.entities.add_group
              lg.name = lname
              lg.layer = layer

              items = ldef['items']
              next unless items.is_a?(Array)
              items.each do |item|
                next unless item.is_a?(Hash)
                ok = case item['t'].to_s
                     when 'prism'
                       r = build_prism(lg.entities, item, layer, mat)
                       stats['prisms'] += 1 if r
                       r
                     when 'pline'
                       r = build_pline(lg.entities, item, layer)
                       stats['plines'] += 1 if r
                       r
                     when 'text'
                       r = build_text(lg.entities, item, layer)
                       stats['texts'] += 1 if r
                       r
                     else
                       false
                     end
                stats['skipped'] += 1 unless ok
              end
              lg.erase! if lg.valid? && lg.entities.length == 0
            end
          end

          model.commit_operation
        rescue StandardError
          model.abort_operation
          raise
        end
        stats
      end
    end
  end
end
