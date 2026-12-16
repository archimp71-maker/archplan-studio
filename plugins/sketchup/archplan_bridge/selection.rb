# encoding: UTF-8
#
# ArchPlan Bridge — Export current SketchUp selection back to ArchPlan Studio (meters).
# Ruby 2.2 compatible (SketchUp Pro 2017–2026).

module ArchPlan
  module Bridge
    module Selection
      IN_TO_M = 0.0254

      def self.pt_m(pt, xform)
        p = xform ? pt.transform(xform) : pt
        [(p.x.to_f * IN_TO_M).round(4), (p.y.to_f * IN_TO_M).round(4), (p.z.to_f * IN_TO_M).round(4)]
      end

      def self.collect_entities(entities, xform, polylines, counts)
        loose_edges = []
        entities.each do |ent|
          if ent.is_a?(Sketchup::Face)
            loop_verts = ent.outer_loop.vertices
            pts = loop_verts.map { |v| pt_m(v.position, xform) }
            if pts.length >= 3
              polylines << { 'pts' => pts, 'closed' => true }
              counts[:faces] += 1
            end
          elsif ent.is_a?(Sketchup::Edge)
            # Only export standalone edges (not already exported via a selected Face)
            loose_edges << ent if ent.faces.empty? || !ent.faces.any? { |f| entities.include?(f) }
          elsif ent.is_a?(Sketchup::Group)
            sub_xform = xform ? (xform * ent.transformation) : ent.transformation
            collect_entities(ent.entities, sub_xform, polylines, counts)
          elsif ent.is_a?(Sketchup::ComponentInstance)
            sub_xform = xform ? (xform * ent.transformation) : ent.transformation
            collect_entities(ent.definition.entities, sub_xform, polylines, counts)
          end
        end

        # Chain loose edges where endpoints touch; otherwise emit 2-pt segments.
        unless loose_edges.empty?
          segs = loose_edges.map { |e| [pt_m(e.start.position, xform), pt_m(e.end.position, xform)] }
          chained = chain_segments(segs)
          chained.each do |ch|
            polylines << ch
            counts[:edges] += 1
          end
        end
      end

      def self.same_pt?(a, b)
        (a[0] - b[0]).abs < 1e-3 && (a[1] - b[1]).abs < 1e-3 && (a[2] - b[2]).abs < 1e-3
      end

      def self.chain_segments(segs)
        pool = segs.dup
        out = []
        until pool.empty?
          cur = pool.shift.dup
          grew = true
          while grew
            grew = false
            pool.each_with_index do |seg, idx|
              if same_pt?(cur.last, seg[0])
                cur << seg[1]
                pool.delete_at(idx)
                grew = true
                break
              elsif same_pt?(cur.last, seg[1])
                cur << seg[0]
                pool.delete_at(idx)
                grew = true
                break
              elsif same_pt?(cur.first, seg[1])
                cur.unshift(seg[0])
                pool.delete_at(idx)
                grew = true
                break
              elsif same_pt?(cur.first, seg[0])
                cur.unshift(seg[1])
                pool.delete_at(idx)
                grew = true
                break
              end
            end
          end
          closed = cur.length >= 4 && same_pt?(cur.first, cur.last)
          cur.pop if closed
          out << { 'pts' => cur, 'closed' => closed }
        end
        out
      end

      def self.collect(model)
        polylines = []
        counts = { :faces => 0, :edges => 0 }
        sel = model.selection.to_a
        collect_entities(sel, nil, polylines, counts)
        note = "면 #{counts[:faces]}개, 선 #{counts[:edges]}개 (총 #{polylines.length}개 폴리선)"
        { 'polylines' => polylines, 'note' => note }
      end
    end
  end
end
